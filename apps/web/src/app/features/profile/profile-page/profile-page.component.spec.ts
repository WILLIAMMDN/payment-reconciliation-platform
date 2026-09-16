import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideNzIcons } from 'ng-zorro-antd/icon';
import {
  ArrowLeftOutline,
  CameraOutline,
  CheckCircleOutline,
  ExclamationCircleOutline,
  SyncOutline,
} from '@ant-design/icons-angular/icons';
import { of, throwError } from 'rxjs';

import { AuthUser } from '../../../core/auth/auth-session.model';
import { AuthSessionService } from '../../../core/auth/auth-session.service';
import { ProfilePageComponent } from './profile-page.component';

describe('ProfilePageComponent', () => {
  let fixture: ComponentFixture<ProfilePageComponent>;
  let component: ProfilePageComponent;

  const initialUser: AuthUser = {
    id: 'user-1',
    email: 'ana@example.com',
    fullName: 'Ana Torres',
    phone: '+51 999 888 777',
    avatarPath: null,
  };
  const user = signal<AuthUser | null>(initialUser);
  const mockAuth = {
    user,
    updateProfile: vi.fn(),
    uploadAvatar: vi.fn(),
    getAvatarSignedUrl: vi.fn(),
  };

  beforeEach(async () => {
    user.set(initialUser);
    mockAuth.updateProfile.mockReset().mockImplementation((profile) =>
      of({
        ...initialUser,
        fullName: profile.fullName,
        phone: profile.phone,
        avatarPath: profile.avatarPath ?? initialUser.avatarPath,
      }),
    );
    mockAuth.uploadAvatar.mockReset().mockReturnValue(of('user-1/avatar.jpg'));
    mockAuth.getAvatarSignedUrl
      .mockReset()
      .mockReturnValue(of('https://storage.test/signed-avatar'));

    await TestBed.configureTestingModule({
      imports: [ProfilePageComponent],
      providers: [
        provideRouter([]),
        provideNzIcons([
          ArrowLeftOutline,
          CameraOutline,
          CheckCircleOutline,
          ExclamationCircleOutline,
          SyncOutline,
        ]),
        { provide: AuthSessionService, useValue: mockAuth },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ProfilePageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('renders the account identity and starts without unsaved changes', () => {
    const element = fixture.nativeElement as HTMLElement;

    expect(component.fullName()).toBe('Ana Torres');
    expect(component.phone()).toBe('+51 999 888 777');
    expect(component.hasUnsavedChanges()).toBe(false);
    expect((element.querySelector('[data-testid="input-email"]') as HTMLInputElement).value).toBe(
      'ana@example.com',
    );
  });

  it('updates full name and phone without a full page reload', async () => {
    component.fullName.set('Ana María Torres');
    component.phone.set('+51 955 444 333');

    await component.saveProfile();

    expect(mockAuth.updateProfile).toHaveBeenCalledWith({
      fullName: 'Ana María Torres',
      phone: '+51 955 444 333',
    });
    expect(component.successMessage()).toContain('guardaron');
    expect(component.hasUnsavedChanges()).toBe(false);
  });

  it('keeps the form recoverable when Supabase rejects the update', async () => {
    mockAuth.updateProfile.mockReturnValue(
      throwError(() => new Error('No se pudieron guardar los cambios del perfil.')),
    );
    component.fullName.set('Nombre nuevo');

    await component.saveProfile();

    expect(component.errorMessage()).toContain('No se pudieron guardar');
    expect(component.isSaving()).toBe(false);
    expect(component.hasUnsavedChanges()).toBe(true);
  });

  it('uploads an accepted avatar and persists only its owned storage path', async () => {
    const file = new File(['avatar'], 'photo.jpg', { type: 'image/jpeg' });
    component.selectedAvatar.set(file);

    await component.saveProfile();

    expect(mockAuth.uploadAvatar).toHaveBeenCalledWith(file);
    expect(mockAuth.updateProfile).toHaveBeenLastCalledWith({
      fullName: 'Ana Torres',
      phone: '+51 999 888 777',
      avatarPath: 'user-1/avatar.jpg',
    });
    expect(mockAuth.getAvatarSignedUrl).toHaveBeenCalledWith('user-1/avatar.jpg');
    expect(component.avatarPreview()).toBe('https://storage.test/signed-avatar');
    expect(component.selectedAvatar()).toBeNull();
  });

  it('saves text fields when the avatars bucket is not available and keeps the photo retryable', async () => {
    const file = new File(['avatar'], 'photo.jpg', { type: 'image/jpeg' });
    component.selectedAvatar.set(file);
    component.fullName.set('Ana Actualizada');
    mockAuth.uploadAvatar.mockReturnValue(throwError(() => new Error('No se pudo subir la foto.')));

    await component.saveProfile();

    expect(mockAuth.updateProfile).toHaveBeenCalledWith({
      fullName: 'Ana Actualizada',
      phone: '+51 999 888 777',
    });
    expect(component.errorMessage()).toContain('sí fueron guardados');
    expect(component.selectedAvatar()).toBe(file);
  });
});
