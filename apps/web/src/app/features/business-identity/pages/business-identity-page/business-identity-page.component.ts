import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { NzMessageService } from 'ng-zorro-antd/message';
import { firstValueFrom } from 'rxjs';

import { BusinessContextService } from '../../../../core/business/business-context.service';
import { getApiErrorMessage } from '../../../../core/errors/api-error-mapper';
import { BusinessBrandingApiService } from '../../data-access/business-branding-api.service';
import {
  BusinessBranding,
  BusinessBrandingFormValue,
  LogoMimeType,
  buildUpdateRequest,
  mapBusinessBrandingResponse,
  toFormValue,
} from '../../data-access/business-branding-http.models';
import {
  ALLOWED_LOGO_MIME_TYPES,
  MAX_LOGO_SIZE_BYTES,
  isAllowedLogoMimeType,
  validateBrandingForm,
} from '../../domain/business-branding-validation';

type LoadStatus = 'loading' | 'ready' | 'error';
type SaveStatus = 'idle' | 'saving' | 'error';
type LogoUploadStatus = 'idle' | 'preparing' | 'uploading' | 'finalizing' | 'uploaded' | 'error';

@Component({
  selector: 'app-business-identity-page',
  standalone: true,
  imports: [CommonModule, FormsModule, NzIconDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './business-identity-page.component.html',
  styleUrl: './business-identity-page.component.css',
})
export class BusinessIdentityPageComponent implements OnInit, OnDestroy {
  private readonly businessContext = inject(BusinessContextService);
  private readonly api = inject(BusinessBrandingApiService);
  private readonly message = inject(NzMessageService);

  readonly activeBusinessId = this.businessContext.activeBusinessId;
  readonly canManage = computed(() =>
    this.businessContext.hasPermission('manage_business_settings')
  );

  // Load state
  readonly loadStatus = signal<LoadStatus>('loading');
  readonly loadErrorMessage = signal<string | null>(null);
  readonly branding = signal<BusinessBranding | null>(null);

  // Editable field state (flat signals bind cleanly to [ngModel]).
  // `savedFormSignal` must be a real signal, not a plain field: `isDirty`
  // below is a `computed()` and only re-evaluates when a *signal* dependency
  // it read actually changes value. A plain mutable field is invisible to
  // that dependency tracking, so mutating it silently would leave `isDirty`
  // stuck on a stale cached result.
  private readonly savedFormSignal = signal<BusinessBrandingFormValue>({
    displayName: '',
    primaryColor: '',
    secondaryColor: '',
    receiptFooterText: '',
  });
  readonly displayName = signal('');
  readonly primaryColor = signal('');
  readonly secondaryColor = signal('');
  readonly receiptFooterText = signal('');

  readonly currentForm = computed<BusinessBrandingFormValue>(() => ({
    displayName: this.displayName(),
    primaryColor: this.primaryColor(),
    secondaryColor: this.secondaryColor(),
    receiptFooterText: this.receiptFooterText(),
  }));
  readonly fieldErrors = computed(() => validateBrandingForm(this.currentForm()));
  readonly hasFieldErrors = computed(() => Object.keys(this.fieldErrors()).length > 0);
  readonly isDirty = computed(
    () => JSON.stringify(this.currentForm()) !== JSON.stringify(this.savedFormSignal())
  );

  // Save state
  readonly saveStatus = signal<SaveStatus>('idle');
  readonly saveErrorMessage = signal<string | null>(null);

  // Logo upload state
  readonly logoUploadStatus = signal<LogoUploadStatus>('idle');
  readonly logoUploadErrorMessage = signal<string | null>(null);
  readonly logoPreviewUrl = signal<string | null>(null);
  private selectedLogoFile: File | null = null;
  private objectUrlToRevoke: string | null = null;
  private loadedForBusinessId: string | null = null;

  constructor() {
    // Tenant isolation: never let an edited-but-unsaved form or a stale logo
    // preview from one business bleed into another after the user switches.
    effect(() => {
      const activeId = this.activeBusinessId();
      if (this.loadedForBusinessId && activeId && activeId !== this.loadedForBusinessId) {
        this.onBusinessChanged();
      }
    });
  }

  ngOnInit(): void {
    void this.load();
  }

  ngOnDestroy(): void {
    if (this.objectUrlToRevoke) {
      URL.revokeObjectURL(this.objectUrlToRevoke);
    }
  }

  async load(): Promise<void> {
    this.loadStatus.set('loading');
    this.loadErrorMessage.set(null);
    try {
      const dto = await firstValueFrom(this.api.getBranding());
      const domain = mapBusinessBrandingResponse(dto);
      this.applyServerSnapshot(domain);
      this.loadedForBusinessId = this.activeBusinessId();
      this.loadStatus.set('ready');
    } catch (err: unknown) {
      this.loadStatus.set('error');
      this.loadErrorMessage.set(
        getApiErrorMessage(err, 'No se pudo cargar la identidad del negocio.')
      );
    }
  }

  private applyServerSnapshot(domain: BusinessBranding): void {
    this.branding.set(domain);
    const form = toFormValue(domain);
    this.savedFormSignal.set(form);
    this.displayName.set(form.displayName);
    this.primaryColor.set(form.primaryColor);
    this.secondaryColor.set(form.secondaryColor);
    this.receiptFooterText.set(form.receiptFooterText);
  }

  resetForm(): void {
    const saved = this.savedFormSignal();
    this.displayName.set(saved.displayName);
    this.primaryColor.set(saved.primaryColor);
    this.secondaryColor.set(saved.secondaryColor);
    this.receiptFooterText.set(saved.receiptFooterText);
    this.saveErrorMessage.set(null);
  }

  async save(): Promise<void> {
    if (this.hasFieldErrors() || !this.isDirty() || this.saveStatus() === 'saving') {
      return;
    }

    const payload = buildUpdateRequest(this.currentForm(), this.savedFormSignal());
    if (Object.keys(payload).length === 0) {
      return;
    }

    this.saveStatus.set('saving');
    this.saveErrorMessage.set(null);
    try {
      const dto = await firstValueFrom(this.api.updateBranding(payload));
      this.applyServerSnapshot(mapBusinessBrandingResponse(dto));
      this.saveStatus.set('idle');
      this.message.success('Identidad del negocio actualizada.');
    } catch (err: unknown) {
      this.saveStatus.set('error');
      const msg = getApiErrorMessage(err, 'No se pudo guardar la identidad del negocio.');
      this.saveErrorMessage.set(msg);
      this.message.error(msg);
    }
  }

  /**
   * Bound to the file input's (change) event. Returns the upload promise
   * (ignored by the template binding) so callers -- including tests -- can
   * await the full upload pipeline instead of racing a fire-and-forget call.
   */
  onLogoFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    input.value = ''; // allow re-selecting the same file after an error
    if (!file) {
      return Promise.resolve();
    }

    if (!isAllowedLogoMimeType(file.type)) {
      this.logoUploadStatus.set('error');
      this.logoUploadErrorMessage.set(
        `Formato no soportado. Usa ${ALLOWED_LOGO_MIME_TYPES.join(', ')}.`
      );
      return Promise.resolve();
    }
    if (file.size > MAX_LOGO_SIZE_BYTES) {
      this.logoUploadStatus.set('error');
      this.logoUploadErrorMessage.set('El logo excede el tamaño máximo permitido de 2 MiB.');
      return Promise.resolve();
    }

    this.selectedLogoFile = file;
    if (this.objectUrlToRevoke) {
      URL.revokeObjectURL(this.objectUrlToRevoke);
    }
    const previewUrl = URL.createObjectURL(file);
    this.objectUrlToRevoke = previewUrl;
    this.logoPreviewUrl.set(previewUrl);

    return this.uploadSelectedLogo();
  }

  async retryLogoUpload(): Promise<void> {
    await this.uploadSelectedLogo();
  }

  private onBusinessChanged(): void {
    if (this.objectUrlToRevoke) {
      URL.revokeObjectURL(this.objectUrlToRevoke);
      this.objectUrlToRevoke = null;
    }
    this.logoPreviewUrl.set(null);
    this.selectedLogoFile = null;
    this.logoUploadStatus.set('idle');
    this.logoUploadErrorMessage.set(null);
    this.saveStatus.set('idle');
    this.saveErrorMessage.set(null);
    void this.load();
  }

  private async uploadSelectedLogo(): Promise<void> {
    const file = this.selectedLogoFile;
    if (!file) {
      return;
    }

    this.logoUploadErrorMessage.set(null);
    try {
      this.logoUploadStatus.set('preparing');
      const sha256 = await this.computeSha256(file);
      const mimeType = file.type as LogoMimeType;

      this.logoUploadStatus.set('uploading');
      const intent = await firstValueFrom(
        this.api.requestLogoUploadIntent({ mime_type: mimeType, size_bytes: file.size })
      );
      await firstValueFrom(
        this.api.uploadLogoToPresignedUrl(
          intent.upload_url,
          file,
          mimeType,
          intent.required_headers
        )
      );

      this.logoUploadStatus.set('finalizing');
      const dto = await firstValueFrom(
        this.api.finalizeLogo({
          storage_key: intent.storage_key,
          sha256,
          mime_type: mimeType,
          size_bytes: file.size,
        })
      );

      this.applyServerSnapshot(mapBusinessBrandingResponse(dto));
      this.logoUploadStatus.set('uploaded');
      this.message.success('Logo actualizado con éxito.');
    } catch (err: unknown) {
      this.logoUploadStatus.set('error');
      const msg = getApiErrorMessage(err, 'No se pudo subir el logo.');
      this.logoUploadErrorMessage.set(msg);
      this.message.error(msg);
    }
  }

  private async computeSha256(file: File): Promise<string> {
    const buffer = await file.arrayBuffer();
    const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
}
