import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  EventEmitter,
  Input,
  OnDestroy,
  Output,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { NzIconDirective } from 'ng-zorro-antd/icon';

import { EvidenceCaptureSource, PaymentMethod } from '../../data-access/payments-http.models';

export interface ImageAcquiredEvent {
  readonly file: File | Blob;
  readonly source: EvidenceCaptureSource;
  readonly methodHint?: PaymentMethod;
}

@Component({
  selector: 'app-capture-viewfinder',
  standalone: true,
  imports: [CommonModule, NzIconDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './capture-viewfinder.component.html',
  styleUrl: './capture-viewfinder.component.css',
})
export class CaptureViewfinderComponent implements AfterViewInit, OnDestroy {
  private readonly destroyRef = inject(DestroyRef);

  @Input() defaultMethodHint?: PaymentMethod;
  @Output() readonly imageAcquired = new EventEmitter<ImageAcquiredEvent>();
  @Output() readonly cancelCapture = new EventEmitter<void>();

  @ViewChild('videoElement') videoElementRef?: ElementRef<HTMLVideoElement>;
  @ViewChild('fileInput') fileInputRef?: ElementRef<HTMLInputElement>;

  readonly selectedMethod = signal<PaymentMethod | 'AUTO'>('AUTO');
  readonly isCameraActive = signal<boolean>(false);
  readonly cameraError = signal<string | null>(null);
  readonly isCapturing = signal<boolean>(false);

  private mediaStream: MediaStream | null = null;

  ngAfterViewInit(): void {
    if (this.defaultMethodHint) {
      this.selectedMethod.set(this.defaultMethodHint);
    }
    void this.startCamera();
  }

  async startCamera(): Promise<void> {
    this.cameraError.set(null);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      this.cameraError.set(
        'La cámara directa no está disponible en este navegador. Usa el botón de subir comprobante.'
      );
      return;
    }

    try {
      // Prefer environment (back) camera on mobile devices
      const constraints: MediaStreamConstraints = {
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      this.mediaStream = stream;

      const video = this.videoElementRef?.nativeElement;
      if (video) {
        video.srcObject = stream;
        await video.play();
        this.isCameraActive.set(true);
      }
    } catch (err: unknown) {
      const error = err as Error;
      if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
        this.cameraError.set(
          'Permiso de cámara denegado. Puedes habilitarlo en los ajustes de tu navegador o seleccionar una foto desde tu dispositivo.'
        );
      } else {
        this.cameraError.set(
          'No se pudo acceder a la cámara. Puedes subir el comprobante desde la galería o explorador.'
        );
      }
      this.isCameraActive.set(false);
    }
  }

  captureFrame(): void {
    const video = this.videoElementRef?.nativeElement;
    if (!video || !this.isCameraActive()) {
      return;
    }

    this.isCapturing.set(true);
    try {
      const width = video.videoWidth || 1280;
      const height = video.videoHeight || 720;

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('No se pudo crear contexto de imagen para la captura.');
      }

      ctx.drawImage(video, 0, 0, width, height);

      canvas.toBlob(
        (blob) => {
          this.isCapturing.set(false);
          if (!blob) return;

          const file = new File([blob], `receipt_${Date.now()}.jpg`, {
            type: 'image/jpeg',
          });
          this.emitAcquisition(file, 'CAMERA');
        },
        'image/jpeg',
        0.92
      );
    } catch {
      this.isCapturing.set(false);
    }
  }

  onFileInputSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    this.emitAcquisition(file, 'FILE');
  }

  openGallery(): void {
    this.fileInputRef?.nativeElement.click();
  }

  setMethod(method: PaymentMethod | 'AUTO'): void {
    this.selectedMethod.set(method);
  }

  private emitAcquisition(file: File | Blob, source: EvidenceCaptureSource): void {
    this.stopCamera();
    const method = this.selectedMethod();
    this.imageAcquired.emit({
      file,
      source,
      methodHint: method === 'AUTO' ? undefined : method,
    });
  }

  stopCamera(): void {
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((track) => track.stop());
      this.mediaStream = null;
    }
    const video = this.videoElementRef?.nativeElement;
    if (video) {
      video.srcObject = null;
    }
    this.isCameraActive.set(false);
  }

  ngOnDestroy(): void {
    this.stopCamera();
  }
}
