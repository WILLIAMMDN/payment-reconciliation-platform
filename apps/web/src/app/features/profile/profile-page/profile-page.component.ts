import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NzIconDirective } from 'ng-zorro-antd/icon';
import { NzMessageService } from 'ng-zorro-antd/message';
import { firstValueFrom } from 'rxjs';

import { AuthSessionService } from '../../../core/auth/auth-session.service';

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const ALLOWED_AVATAR_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

@Component({
  selector: 'app-profile-page',
  standalone: true,
  imports: [CommonModule, FormsModule, NzIconDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './profile-page.component.html',
  styleUrl: './profile-page.component.css',
})
export class ProfilePageComponent implements OnInit {
  private readonly auth = inject(AuthSessionService);
  private readonly message = inject(NzMessageService);

  readonly user = this.auth.user;
  readonly displayName = signal<string>('');
  readonly phone = signal<string>('');
  readonly avatarPreview = signal<string | null>(null);
  readonly selectedAvatar = signal<File | null>(null);
  readonly isSaving = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  readonly initials = computed(() => {
    const source = this.displayName().trim() || this.user()?.email || 'Q';
    const parts = source.split(/\s+/).filter(Boolean);
    if (parts.length === 1) {
      return parts[0].slice(0, 2).toUpperCase();
    }
    return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
  });

  ngOnInit(): void {
    const user = this.user();
    this.displayName.set(user?.displayName || '');
    this.phone.set(user?.phone || '');
    this.avatarPreview.set(user?.avatarUrl || null);
  }

  onAvatarSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    this.errorMessage.set(null);

    if (!file) {
      return;
    }
    if (!ALLOWED_AVATAR_TYPES.has(file.type)) {
      this.errorMessage.set('La foto debe ser JPG, PNG o WEBP.');
      input.value = '';
      return;
    }
    if (file.size <= 0 || file.size > MAX_AVATAR_BYTES) {
      this.errorMessage.set('La foto debe pesar como máximo 2 MB.');
      input.value = '';
      return;
    }

    this.selectedAvatar.set(file);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        this.avatarPreview.set(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  async saveProfile(): Promise<void> {
    if (this.isSaving()) {
      return;
    }

    const name = this.displayName().trim();
    const phone = this.phone().trim();
    if (name.length < 2 || name.length > 80) {
      this.errorMessage.set('Ingresa un nombre de entre 2 y 80 caracteres.');
      return;
    }
    if (phone && !/^\+?[0-9\s-]{7,20}$/.test(phone)) {
      this.errorMessage.set('Ingresa un número de teléfono válido.');
      return;
    }

    this.isSaving.set(true);
    this.errorMessage.set(null);

    try {
      let avatarUrl = this.user()?.avatarUrl;
      const avatar = this.selectedAvatar();
      if (avatar) {
        avatarUrl = await firstValueFrom(this.auth.uploadAvatar(avatar));
      }

      const updated = await firstValueFrom(
        this.auth.updateProfile({
          displayName: name,
          phone,
          ...(avatarUrl ? { avatarUrl } : {}),
        })
      );

      this.selectedAvatar.set(null);
      this.avatarPreview.set(updated.avatarUrl || avatarUrl || null);
      this.message.success('Perfil actualizado correctamente.');
    } catch (err: unknown) {
      const message = (err as Error)?.message || 'No se pudo actualizar el perfil.';
      this.errorMessage.set(message);
      this.message.error(message);
    } finally {
      this.isSaving.set(false);
    }
  }
}
