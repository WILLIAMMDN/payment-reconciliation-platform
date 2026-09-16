import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { firstValueFrom } from 'rxjs';

import { AuthSessionService } from '../../../core/auth/auth-session.service';
import { getAvatarValidationError } from '../../../core/auth/profile-avatar';

@Component({
  selector: 'app-profile-page',
  standalone: true,
  imports: [FormsModule, RouterLink, NzIconDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './profile-page.component.html',
  styleUrl: './profile-page.component.css',
})
export class ProfilePageComponent implements OnInit, OnDestroy {
  private readonly auth = inject(AuthSessionService);
  private previewObjectUrl: string | null = null;

  readonly user = this.auth.user;
  readonly fullName = signal('');
  readonly phone = signal('');
  readonly avatarPreview = signal<string | null>(null);
  readonly selectedAvatar = signal<File | null>(null);
  readonly isAvatarLoading = signal(false);
  readonly isSaving = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);

  private readonly savedFullName = signal('');
  private readonly savedPhone = signal('');

  readonly hasUnsavedChanges = computed(
    () =>
      this.fullName().trim() !== this.savedFullName() ||
      this.phone().trim() !== this.savedPhone() ||
      this.selectedAvatar() !== null,
  );

  readonly initials = computed(() => {
    const source = this.fullName().trim() || this.user()?.email || 'Q';
    const parts = source.split(/\s+/).filter(Boolean);
    if (parts.length === 1) {
      return parts[0].slice(0, 2).toUpperCase();
    }
    return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
  });

  ngOnInit(): void {
    const user = this.user();
    const fullName = user?.fullName ?? '';
    const phone = user?.phone ?? '';
    this.fullName.set(fullName);
    this.phone.set(phone);
    this.savedFullName.set(fullName);
    this.savedPhone.set(phone);

    if (user?.avatarPath) {
      void this.loadSignedAvatar(user.avatarPath, user.providerAvatarUrl);
    } else {
      this.avatarPreview.set(user?.providerAvatarUrl ?? null);
    }
  }

  ngOnDestroy(): void {
    this.revokePreviewObjectUrl();
  }

  onAvatarSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    this.clearMessages();

    if (!file) {
      return;
    }

    const validationError = getAvatarValidationError(file);
    if (validationError) {
      this.errorMessage.set(validationError);
      input.value = '';
      return;
    }

    this.revokePreviewObjectUrl();
    this.previewObjectUrl = URL.createObjectURL(file);
    this.selectedAvatar.set(file);
    this.avatarPreview.set(this.previewObjectUrl);
    input.value = '';
  }

  discardSelectedAvatar(): void {
    this.selectedAvatar.set(null);
    this.revokePreviewObjectUrl();
    const user = this.user();
    if (user?.avatarPath) {
      void this.loadSignedAvatar(user.avatarPath, user.providerAvatarUrl);
    } else {
      this.avatarPreview.set(user?.providerAvatarUrl ?? null);
    }
  }

  async saveProfile(): Promise<void> {
    if (this.isSaving() || !this.hasUnsavedChanges()) {
      return;
    }

    const fullName = this.fullName().trim();
    const phone = this.phone().trim();
    const validationMessage = this.validateForm(fullName, phone);
    if (validationMessage) {
      this.errorMessage.set(validationMessage);
      return;
    }

    this.isSaving.set(true);
    this.clearMessages();

    try {
      let updated = await firstValueFrom(this.auth.updateProfile({ fullName, phone }));
      this.rememberSavedText(updated.fullName ?? fullName, updated.phone ?? '');

      const avatar = this.selectedAvatar();
      if (avatar) {
        let avatarPath: string;
        try {
          avatarPath = await firstValueFrom(this.auth.uploadAvatar(avatar));
        } catch (error: unknown) {
          this.errorMessage.set(
            `${this.getErrorMessage(error)} Tu nombre y teléfono sí fueron guardados.`,
          );
          return;
        }

        updated = await firstValueFrom(this.auth.updateProfile({ fullName, phone, avatarPath }));
        this.selectedAvatar.set(null);
        this.revokePreviewObjectUrl();
        await this.loadSignedAvatar(avatarPath, updated.providerAvatarUrl);
      }

      this.rememberSavedText(updated.fullName ?? fullName, updated.phone ?? '');
      this.successMessage.set('Tus cambios se guardaron correctamente.');
    } catch (error: unknown) {
      this.errorMessage.set(this.getErrorMessage(error));
    } finally {
      this.isSaving.set(false);
    }
  }

  private async loadSignedAvatar(avatarPath: string, fallbackUrl?: string): Promise<void> {
    this.isAvatarLoading.set(true);
    try {
      const signedUrl = await firstValueFrom(this.auth.getAvatarSignedUrl(avatarPath));
      this.avatarPreview.set(signedUrl);
    } catch {
      this.avatarPreview.set(fallbackUrl ?? null);
    } finally {
      this.isAvatarLoading.set(false);
    }
  }

  private validateForm(fullName: string, phone: string): string | null {
    if (fullName.length < 2 || fullName.length > 80) {
      return 'Ingresa un nombre de entre 2 y 80 caracteres.';
    }
    if (phone && !/^\+?[0-9\s-]{7,20}$/.test(phone)) {
      return 'Ingresa un número de teléfono válido.';
    }
    return null;
  }

  private rememberSavedText(fullName: string, phone: string): void {
    this.fullName.set(fullName);
    this.phone.set(phone);
    this.savedFullName.set(fullName);
    this.savedPhone.set(phone);
  }

  private clearMessages(): void {
    this.errorMessage.set(null);
    this.successMessage.set(null);
  }

  private getErrorMessage(error: unknown): string {
    return error instanceof Error
      ? error.message
      : 'No se pudo actualizar el perfil. Intenta nuevamente.';
  }

  private revokePreviewObjectUrl(): void {
    if (this.previewObjectUrl) {
      URL.revokeObjectURL(this.previewObjectUrl);
      this.previewObjectUrl = null;
    }
  }
}
