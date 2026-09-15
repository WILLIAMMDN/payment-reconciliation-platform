import '@angular/compiler';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import { NzMessageService } from 'ng-zorro-antd/message';
import {
  CheckCircleOutline,
  ExclamationCircleOutline,
  PictureOutline,
  ReloadOutline,
  SyncOutline,
  UploadOutline,
} from '@ant-design/icons-angular/icons';
import { HttpErrorResponse } from '@angular/common/http';
import { Signal, signal } from '@angular/core';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { BusinessIdentityPageComponent } from './business-identity-page.component';
import { BusinessContextService } from '../../../../core/business/business-context.service';
import { BusinessBrandingApiService } from '../../data-access/business-branding-api.service';
import { BusinessBrandingResponseDto } from '../../data-access/business-branding-http.models';

describe('BusinessIdentityPageComponent', () => {
  let component: BusinessIdentityPageComponent;
  let fixture: ComponentFixture<BusinessIdentityPageComponent>;

  let apiMock: {
    getBranding: ReturnType<typeof vi.fn>;
    updateBranding: ReturnType<typeof vi.fn>;
    requestLogoUploadIntent: ReturnType<typeof vi.fn>;
    uploadLogoToPresignedUrl: ReturnType<typeof vi.fn>;
    finalizeLogo: ReturnType<typeof vi.fn>;
  };
  let activeBusinessIdSignal: ReturnType<typeof signal<string | null>>;
  let businessContextMock: {
    activeBusinessId: Signal<string | null>;
    hasPermission: ReturnType<typeof vi.fn>;
  };
  let messageMock: {
    success: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
    warning: ReturnType<typeof vi.fn>;
  };

  const emptyBranding: BusinessBrandingResponseDto = {
    business_id: 'biz-1',
    display_name: null,
    primary_color: null,
    secondary_color: null,
    receipt_footer_text: null,
    logo: null,
    created_at: null,
    updated_at: null,
  };

  const populatedBranding: BusinessBrandingResponseDto = {
    business_id: 'biz-1',
    display_name: 'Botica Central',
    primary_color: '#255DFF',
    secondary_color: '#B8FF00',
    receipt_footer_text: 'Gracias por su compra',
    logo: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };

  function fakeFileInputEvent(file: File): Event {
    return { target: { files: [file], value: '' } } as unknown as Event;
  }

  beforeEach(async () => {
    apiMock = {
      getBranding: vi.fn().mockReturnValue(of(emptyBranding)),
      updateBranding: vi.fn(),
      requestLogoUploadIntent: vi.fn().mockReturnValue(
        of({
          storage_key: 'business/biz-1/branding/staging/obj-1',
          upload_url: 'https://storage.local/upload',
          expires_at: '2026-01-01T00:15:00Z',
          required_headers: { 'Content-Type': 'image/png' },
        })
      ),
      uploadLogoToPresignedUrl: vi.fn().mockReturnValue(of(undefined)),
      finalizeLogo: vi.fn(),
    };

    activeBusinessIdSignal = signal<string | null>('biz-1');
    businessContextMock = {
      activeBusinessId: activeBusinessIdSignal,
      hasPermission: vi.fn().mockReturnValue(true),
    };

    messageMock = {
      success: vi.fn(),
      error: vi.fn(),
      warning: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [BusinessIdentityPageComponent],
      providers: [
        provideNoopAnimations(),
        provideNzIcons([
          SyncOutline,
          ExclamationCircleOutline,
          ReloadOutline,
          UploadOutline,
          PictureOutline,
          CheckCircleOutline,
        ]),
        { provide: BusinessBrandingApiService, useValue: apiMock },
        { provide: BusinessContextService, useValue: businessContextMock },
        { provide: NzMessageService, useValue: messageMock },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(BusinessIdentityPageComponent);
    component = fixture.componentInstance;
  });

  it('shows the loading state before data resolves, then the empty/default state', async () => {
    fixture.detectChanges();
    expect(component.loadStatus()).toBe('loading');

    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.loadStatus()).toBe('ready');
    expect(component.displayName()).toBe('');
    expect(component.primaryColor()).toBe('');
    expect(component.isDirty()).toBe(false);
  });

  it('shows an error state with retry when loading fails', async () => {
    apiMock.getBranding.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 500 }))
    );

    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.loadStatus()).toBe('error');
    expect(component.loadErrorMessage()).toBeTruthy();
  });

  it('loads populated branding and reflects it in the form fields', async () => {
    apiMock.getBranding.mockReturnValue(of(populatedBranding));

    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.displayName()).toBe('Botica Central');
    expect(component.primaryColor()).toBe('#255DFF');
    expect(component.isDirty()).toBe(false);
  });

  describe('editing and dirty state', () => {
    beforeEach(async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    });

    it('becomes dirty after editing a field and clean again after reset', () => {
      expect(component.isDirty()).toBe(false);

      component.displayName.set('Nueva Botica');
      expect(component.isDirty()).toBe(true);

      component.resetForm();
      expect(component.isDirty()).toBe(false);
      expect(component.displayName()).toBe('');
    });

    it('flags an invalid hex color and blocks save', async () => {
      component.primaryColor.set('not-a-color');
      expect(component.fieldErrors().primaryColor).toBeTruthy();
      expect(component.hasFieldErrors()).toBe(true);

      await component.save();

      expect(apiMock.updateBranding).not.toHaveBeenCalled();
    });

    it('saves only the changed fields and clears dirty state on success', async () => {
      apiMock.updateBranding.mockReturnValue(
        of({ ...emptyBranding, display_name: 'Nueva Botica' })
      );

      component.displayName.set('Nueva Botica');
      await component.save();

      expect(apiMock.updateBranding).toHaveBeenCalledWith({ display_name: 'Nueva Botica' });
      expect(component.saveStatus()).toBe('idle');
      expect(component.isDirty()).toBe(false);
      expect(messageMock.success).toHaveBeenCalled();
    });

    it('surfaces a save error and keeps the edited value for retry', async () => {
      apiMock.updateBranding.mockReturnValue(
        throwError(() => new HttpErrorResponse({ status: 403, error: { application_code: 'permission_denied' } }))
      );

      component.displayName.set('Nueva Botica');
      await component.save();

      expect(component.saveStatus()).toBe('error');
      expect(component.saveErrorMessage()).toBeTruthy();
      expect(component.displayName()).toBe('Nueva Botica'); // not reverted
      expect(messageMock.error).toHaveBeenCalled();
    });

    it('does nothing when save is called with no changes', async () => {
      await component.save();
      expect(apiMock.updateBranding).not.toHaveBeenCalled();
    });
  });

  describe('logo upload', () => {
    beforeEach(async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    });

    it('rejects a disallowed file type before contacting the backend', () => {
      const file = new File(['<svg></svg>'], 'logo.svg', { type: 'image/svg+xml' });

      component.onLogoFileSelected(fakeFileInputEvent(file));

      expect(component.logoUploadStatus()).toBe('error');
      expect(component.logoUploadErrorMessage()).toContain('Formato no soportado');
      expect(apiMock.requestLogoUploadIntent).not.toHaveBeenCalled();
    });

    it('rejects an oversized file before contacting the backend', () => {
      const oversized = new Uint8Array(2 * 1024 * 1024 + 1);
      const file = new File([oversized], 'logo.png', { type: 'image/png' });

      component.onLogoFileSelected(fakeFileInputEvent(file));

      expect(component.logoUploadStatus()).toBe('error');
      expect(component.logoUploadErrorMessage()).toContain('2 MiB');
      expect(apiMock.requestLogoUploadIntent).not.toHaveBeenCalled();
    });

    it('runs the full upload pipeline (hash -> intent -> PUT -> finalize) on a valid file', async () => {
      apiMock.finalizeLogo.mockReturnValue(
        of({
          ...emptyBranding,
          logo: {
            url: 'https://storage.local/signed',
            mime_type: 'image/png',
            size_bytes: 12,
            uploaded_at: '2026-01-01T00:00:00Z',
          },
        })
      );
      const file = new File(['tiny-png-bytes'], 'logo.png', { type: 'image/png' });

      await component.onLogoFileSelected(fakeFileInputEvent(file));

      expect(apiMock.requestLogoUploadIntent).toHaveBeenCalledWith({
        mime_type: 'image/png',
        size_bytes: file.size,
      });
      expect(apiMock.uploadLogoToPresignedUrl).toHaveBeenCalled();
      expect(apiMock.finalizeLogo).toHaveBeenCalledWith(
        expect.objectContaining({
          storage_key: 'business/biz-1/branding/staging/obj-1',
          mime_type: 'image/png',
          size_bytes: file.size,
        })
      );
      expect(component.logoUploadStatus()).toBe('uploaded');
      expect(component.branding()?.logo?.url).toBe('https://storage.local/signed');
    });

    it('surfaces a finalize error (e.g. MIME spoof rejection) and allows retry', async () => {
      apiMock.finalizeLogo.mockReturnValue(
        throwError(
          () =>
            new HttpErrorResponse({
              status: 422,
              error: { application_code: 'logo_mime_spoofed' },
            })
        )
      );
      const file = new File(['fake-bytes'], 'logo.png', { type: 'image/png' });

      await component.onLogoFileSelected(fakeFileInputEvent(file));

      expect(component.logoUploadStatus()).toBe('error');
      expect(component.logoUploadErrorMessage()).toBeTruthy();

      // Retry re-runs the same pipeline using the previously selected file.
      apiMock.finalizeLogo.mockReturnValue(
        of({
          ...emptyBranding,
          logo: {
            url: 'https://storage.local/signed-2',
            mime_type: 'image/png',
            size_bytes: 10,
            uploaded_at: '2026-01-01T00:00:00Z',
          },
        })
      );
      await component.retryLogoUpload();

      expect(component.logoUploadStatus()).toBe('uploaded');
    });
  });

  describe('permission gating', () => {
    it('does not allow saving when the active role lacks manage_business_settings', async () => {
      businessContextMock.hasPermission.mockReturnValue(false);

      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(component.canManage()).toBe(false);
    });
  });

  describe('switching the active business', () => {
    it('discards local edits and reloads branding for the newly active business', async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      component.displayName.set('Cambio sin guardar');
      expect(component.isDirty()).toBe(true);

      apiMock.getBranding.mockReturnValue(of(populatedBranding));
      activeBusinessIdSignal.set('biz-2');
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(apiMock.getBranding).toHaveBeenCalledTimes(2);
      expect(component.displayName()).toBe('Botica Central');
      expect(component.isDirty()).toBe(false);
    });
  });
});
