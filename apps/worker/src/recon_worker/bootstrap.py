"""Composition root for worker infrastructure."""

from dataclasses import dataclass

from recon_api.modules.extraction.application.processor import EvidenceExtractionProcessor
from recon_api.modules.payments.infrastructure.storage import S3CompatibleStorageAdapter
from redis.asyncio import Redis

from recon_worker.config import WorkerSettings
from recon_worker.database import WorkerDatabase
from recon_worker.ocr.consumer import EvidenceStreamConsumer
from recon_worker.ocr.runner import EvidenceConsumerRunner
from recon_worker.ocr.tesseract import TesseractOcrEngine
from recon_worker.outbox.dispatcher import OutboxDispatcher
from recon_worker.outbox.repository import OutboxRepository
from recon_worker.redis_stream import RedisStreamPublisher
from recon_worker.runner import WorkerRunner


@dataclass(slots=True)
class WorkerRuntime:
    """Own composed worker services and their network resources."""

    database: WorkerDatabase
    redis: Redis
    dispatcher: OutboxDispatcher
    runner: WorkerRunner

    @classmethod
    def from_settings(cls, settings: WorkerSettings) -> "WorkerRuntime":
        """Wire PostgreSQL, Redis, repository, dispatcher, and loop."""
        database = WorkerDatabase.from_settings(settings)
        redis = Redis.from_url(str(settings.redis_url), decode_responses=True)
        dispatcher = OutboxDispatcher(
            database.session_factory,
            OutboxRepository(),
            RedisStreamPublisher(redis, settings.redis_stream_name),
            batch_size=settings.batch_size,
        )
        runner = WorkerRunner(
            dispatcher,
            poll_interval_seconds=settings.poll_interval_seconds,
            retry_delay_seconds=settings.retry_delay_seconds,
            max_consecutive_errors=settings.max_consecutive_errors,
        )
        return cls(database=database, redis=redis, dispatcher=dispatcher, runner=runner)

    async def close(self) -> None:
        """Close Redis and PostgreSQL resources even after command failure."""
        await self.redis.aclose()
        await self.database.dispose()


@dataclass(slots=True)
class OcrRuntime:
    """Own the isolated Redis evidence consumer and OCR processing resources."""

    database: WorkerDatabase
    redis: Redis
    consumer: EvidenceStreamConsumer
    runner: EvidenceConsumerRunner

    @classmethod
    def from_settings(cls, settings: WorkerSettings) -> "OcrRuntime":
        database = WorkerDatabase.from_settings(settings)
        redis = Redis.from_url(str(settings.redis_url), decode_responses=True)
        storage = S3CompatibleStorageAdapter(
            endpoint_url=settings.s3_endpoint_url,
            region=settings.s3_region,
            bucket=settings.s3_bucket,
            access_key=settings.s3_access_key,
            secret_key=settings.s3_secret_key,
        )
        engine = TesseractOcrEngine(
            binary=settings.tesseract_binary,
            languages=settings.tesseract_languages,
            page_segmentation_mode=settings.tesseract_psm,
            timeout_seconds=settings.tesseract_timeout_seconds,
        )
        processor = EvidenceExtractionProcessor(database.session_factory, storage, engine)
        consumer = EvidenceStreamConsumer(
            redis,
            processor,
            stream_name=settings.redis_stream_name,
            group_name=settings.ocr_consumer_group,
            consumer_name=settings.ocr_consumer_name,
            batch_size=settings.ocr_batch_size,
            reclaim_idle_ms=settings.ocr_reclaim_idle_ms,
        )
        runner = EvidenceConsumerRunner(
            consumer,
            block_ms=settings.ocr_read_block_ms,
            retry_delay_seconds=settings.retry_delay_seconds,
            max_consecutive_errors=settings.max_consecutive_errors,
        )
        return cls(database=database, redis=redis, consumer=consumer, runner=runner)

    async def close(self) -> None:
        await self.redis.aclose()
        await self.database.dispose()
