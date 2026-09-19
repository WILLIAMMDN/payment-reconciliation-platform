import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { NzMessageService } from 'ng-zorro-antd/message';
import { firstValueFrom } from 'rxjs';

import { BusinessContextService } from '../../../../core/business/business-context.service';
import { getApiErrorMessage } from '../../../../core/errors/api-error-mapper';
import { RegistersApiService } from '../../../../core/registers/registers-api.service';
import { BranchRead, RegisterRead } from '../../../../core/registers/registers-http.models';
import { PaymentsApiService } from '../../../payments/data-access/payments-api.service';
import { ExternalPosApiService } from '../../data-access/external-pos-api.service';
import {
  ExternalLocationMappingRead,
  ExternalPaymentMethod,
  ExternalSaleImport,
  ExternalSaleRead,
  ExternalSystemRead,
} from '../../domain/external-pos.models';
import { parseExternalSalesCsv } from '../../utils/external-sales-csv';

@Component({
  selector: 'app-integrations-page',
  standalone: true,
  imports: [CommonModule, FormsModule, NzIconDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './integrations-page.component.html',
  styleUrl: './integrations-page.component.css',
})
export class IntegrationsPageComponent implements OnInit {
  private readonly businessContext = inject(BusinessContextService);
  private readonly externalPosApi = inject(ExternalPosApiService);
  private readonly registersApi = inject(RegistersApiService);
  private readonly paymentsApi = inject(PaymentsApiService);
  private readonly message = inject(NzMessageService);
  private readonly router = inject(Router);

  readonly activeBusiness = this.businessContext.activeBusiness;
  readonly canManageIntegrations = computed(() =>
    this.businessContext.hasPermission('manage_business_settings'),
  );
  readonly canRecordPayment = computed(
    () =>
      this.businessContext.hasPermission('create_digital_payment') &&
      this.businessContext.hasPermission('create_payment_evidence'),
  );

  readonly systems = signal<readonly ExternalSystemRead[]>([]);
  readonly selectedSystemId = signal<string>('');
  readonly mappings = signal<readonly ExternalLocationMappingRead[]>([]);
  readonly branches = signal<readonly BranchRead[]>([]);
  readonly registers = signal<readonly RegisterRead[]>([]);
  readonly sales = signal<readonly ExternalSaleRead[]>([]);
  readonly isLoading = signal(true);
  readonly errorMessage = signal<string | null>(null);

  readonly systemName = signal('PLAZITA POS');
  readonly isCreatingSystem = signal(false);

  readonly externalBranchRef = signal('');
  readonly externalRegisterRef = signal('');
  readonly branchId = signal('');
  readonly registerId = signal('');
  readonly isSavingMapping = signal(false);

  readonly csvFileName = signal<string | null>(null);
  readonly csvSales = signal<readonly ExternalSaleImport[]>([]);
  readonly csvRowCount = signal(0);
  readonly csvError = signal<string | null>(null);
  readonly isImporting = signal(false);
  readonly importedCount = signal(0);

  readonly paymentSale = signal<ExternalSaleRead | null>(null);
  readonly paymentMethod = signal<ExternalPaymentMethod>('YAPE');
  readonly paymentEvidence = signal<File | null>(null);
  readonly isRecordingPayment = signal(false);
  readonly lastPaymentId = signal<string | null>(null);

  readonly selectedSystem = computed(
    () => this.systems().find((system) => system.id === this.selectedSystemId()) ?? null,
  );
  readonly activeBranches = computed(() => this.branches().filter((branch) => branch.status === 'ACTIVE'));
  readonly availableRegisters = computed(() =>
    this.registers().filter(
      (register) => register.status === 'ACTIVE' && register.branch_id === this.branchId(),
    ),
  );
  readonly totalImportedAmount = computed(() =>
    this.sales().reduce((sum, sale) => sum + Number(sale.total_amount), 0),
  );

  ngOnInit(): void {
    void this.loadInitialData();
  }

  private async loadInitialData(): Promise<void> {
    this.isLoading.set(true);
    this.errorMessage.set(null);
    try {
      const [systems, branches, registers, sales] = await Promise.all([
        firstValueFrom(this.externalPosApi.listSystems()),
        firstValueFrom(this.registersApi.listBranches()),
        firstValueFrom(this.registersApi.listRegisters()),
        firstValueFrom(this.externalPosApi.listSales()),
      ]);
      this.systems.set(systems);
      this.branches.set(branches);
      this.registers.set(registers);
      this.sales.set(sales);
      const firstSystem = systems[0];
      if (firstSystem) {
        this.selectedSystemId.set(firstSystem.id);
        await this.loadMappings(firstSystem.id);
      }
    } catch (error: unknown) {
      this.errorMessage.set(getApiErrorMessage(error, 'No se pudo cargar Integraciones POS.'));
    } finally {
      this.isLoading.set(false);
    }
  }

  async selectSystem(systemId: string): Promise<void> {
    this.selectedSystemId.set(systemId);
    await this.loadMappings(systemId);
  }

  private async loadMappings(systemId: string): Promise<void> {
    if (!systemId) {
      this.mappings.set([]);
      return;
    }
    try {
      this.mappings.set(await firstValueFrom(this.externalPosApi.listMappings(systemId)));
    } catch (error: unknown) {
      this.errorMessage.set(getApiErrorMessage(error, 'No se pudieron cargar los mapeos POS.'));
    }
  }

  async createSystem(): Promise<void> {
    const name = this.systemName().trim();
    if (!name) return;
    this.isCreatingSystem.set(true);
    try {
      const created = await firstValueFrom(
        this.externalPosApi.createSystem({ name, system_type: 'GENERIC_POS' }),
      );
      this.systems.update((current) =>
        current.some((system) => system.id === created.id) ? current : [created, ...current],
      );
      this.selectedSystemId.set(created.id);
      await this.loadMappings(created.id);
      this.message.success('Sistema de caja conectado a Qadra.');
    } catch (error: unknown) {
      this.message.error(getApiErrorMessage(error, 'No se pudo crear la integración.'));
    } finally {
      this.isCreatingSystem.set(false);
    }
  }

  onBranchSelected(branchId: string): void {
    this.branchId.set(branchId);
    this.registerId.set('');
  }

  async saveMapping(): Promise<void> {
    const systemId = this.selectedSystemId();
    const branchRef = this.externalBranchRef().trim();
    const registerRef = this.externalRegisterRef().trim();
    if (!systemId || !branchRef || !registerRef || !this.branchId()) {
      this.message.warning('Completa la referencia POS y la sucursal Qadra.');
      return;
    }

    this.isSavingMapping.set(true);
    try {
      await firstValueFrom(
        this.externalPosApi.createMapping(systemId, {
          external_branch_ref: branchRef,
          external_register_ref: registerRef,
          branch_id: this.branchId(),
          register_id: this.registerId() || null,
        }),
      );
      await this.loadMappings(systemId);
      this.externalBranchRef.set('');
      this.externalRegisterRef.set('');
      this.message.success('Mapeo de sucursal y caja guardado.');
    } catch (error: unknown) {
      this.message.error(getApiErrorMessage(error, 'No se pudo guardar el mapeo.'));
    } finally {
      this.isSavingMapping.set(false);
    }
  }

  async onCsvSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    this.csvError.set(null);
    this.csvSales.set([]);
    this.csvRowCount.set(0);
    this.csvFileName.set(file?.name ?? null);
    if (!file) return;

    try {
      const parsed = parseExternalSalesCsv(await file.text());
      this.csvSales.set(parsed.sales);
      this.csvRowCount.set(parsed.rowCount);
    } catch (error: unknown) {
      this.csvError.set(error instanceof Error ? error.message : 'El CSV no es válido.');
    }
  }

  async importCsv(): Promise<void> {
    const systemId = this.selectedSystemId();
    const sales = this.csvSales();
    if (!systemId || sales.length === 0) return;

    this.isImporting.set(true);
    this.importedCount.set(0);
    this.csvError.set(null);
    try {
      for (const sale of sales) {
        await firstValueFrom(
          this.externalPosApi.importSale(
            systemId,
            sale,
            `csv:${systemId}:${sale.external_sale_id}`,
          ),
        );
        this.importedCount.update((count) => count + 1);
      }
      this.sales.set(await firstValueFrom(this.externalPosApi.listSales()));
      this.message.success(`${sales.length} venta(s) importadas desde el POS.`);
    } catch (error: unknown) {
      this.csvError.set(
        getApiErrorMessage(
          error,
          `La importación se detuvo después de ${this.importedCount()} venta(s).`,
        ),
      );
    } finally {
      this.isImporting.set(false);
    }
  }

  openPayment(sale: ExternalSaleRead): void {
    this.paymentSale.set(sale);
    this.paymentMethod.set('YAPE');
    this.paymentEvidence.set(null);
    this.lastPaymentId.set(null);
  }

  closePayment(): void {
    if (!this.isRecordingPayment()) this.paymentSale.set(null);
  }

  onEvidenceSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.paymentEvidence.set(input.files?.[0] ?? null);
  }

  async recordPaymentWithEvidence(): Promise<void> {
    const sale = this.paymentSale();
    const file = this.paymentEvidence();
    if (!sale || !file) {
      this.message.warning('Adjunta la captura o foto del comprobante digital.');
      return;
    }

    this.isRecordingPayment.set(true);
    try {
      const payment = await firstValueFrom(
        this.externalPosApi.recordPayment(
          sale.id,
          {
            client_capture_id: crypto.randomUUID(),
            method: this.paymentMethod(),
            amount: sale.total_amount,
            currency: sale.currency,
            occurred_at: new Date().toISOString(),
          },
          crypto.randomUUID(),
        ),
      );

      const intent = await firstValueFrom(
        this.paymentsApi.requestUploadIntent(payment.id, {
          mime_type: file.type || 'image/jpeg',
          size_bytes: file.size,
          capture_source: 'FILE',
        }),
      );
      await firstValueFrom(
        this.paymentsApi.uploadToPresignedUrl(
          intent.upload_url,
          file,
          file.type || 'image/jpeg',
          intent.upload_fields,
          intent.required_headers,
        ),
      );

      const hash = await this.sha256(file);
      await firstValueFrom(
        this.paymentsApi.finalizeEvidence(
          payment.id,
          {
            storage_key: intent.storage_key,
            sha256: hash,
            mime_type: file.type || 'image/jpeg',
            size_bytes: file.size,
            evidence_type: 'PAYMENT_RECEIPT',
            capture_source: 'FILE',
            captured_at: new Date().toISOString(),
          },
          crypto.randomUUID(),
        ),
      );

      this.lastPaymentId.set(payment.id);
      this.message.success('Pago digital y evidencia asociados a la venta POS.');
    } catch (error: unknown) {
      this.message.error(getApiErrorMessage(error, 'No se pudo registrar el pago con evidencia.'));
    } finally {
      this.isRecordingPayment.set(false);
    }
  }

  viewPayment(): void {
    const paymentId = this.lastPaymentId();
    if (paymentId) void this.router.navigate(['/payments', paymentId]);
  }

  branchName(branchId: string): string {
    return this.branches().find((branch) => branch.id === branchId)?.name ?? 'Sucursal';
  }

  registerName(registerId: string | null): string {
    if (!registerId) return 'Sin caja mapeada';
    return this.registers().find((register) => register.id === registerId)?.name ?? 'Caja';
  }

  private async sha256(file: File): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    return [...new Uint8Array(digest)]
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
  }
}
