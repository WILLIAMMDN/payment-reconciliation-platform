import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NzIconDirective } from 'ng-zorro-antd/icon';

export type NoticeBannerVariant = 'info' | 'warning' | 'error' | 'success' | 'loading';

@Component({
  selector: 'app-notice-banner',
  standalone: true,
  imports: [RouterLink, NzIconDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="notice-banner"
      [class]="'variant-' + variant()"
      [attr.role]="ariaRole()"
      [attr.aria-live]="ariaLive()"
      [attr.aria-label]="ariaLabel()"
    >
      <div class="banner-icon-col" aria-hidden="true">
        <span
          nz-icon
          [nzType]="iconName()"
          [nzSpin]="variant() === 'loading'"
          class="banner-icon"
        ></span>
      </div>

      <div class="banner-content">
        @if (title()) {
          <strong class="banner-title">{{ title() }}</strong>
        }
        @if (message()) {
          <span class="banner-message">{{ message() }}</span>
        }
        <ng-content></ng-content>
      </div>

      @if (actionLabel()) {
        <div class="banner-actions">
          @if (actionRouterLink()) {
            <a
              [routerLink]="actionRouterLink()"
              class="banner-action-link"
              (click)="actionClick.emit()"
            >
              <span>{{ actionLabel() }}</span>
            </a>
          } @else {
            <button
              type="button"
              class="banner-action-btn"
              (click)="actionClick.emit()"
            >
              <span>{{ actionLabel() }}</span>
            </button>
          }
        </div>
      }
    </div>
  `,
  styles: `
    .notice-banner {
      display: flex;
      align-items: center;
      gap: var(--recon-space-1-5);
      padding: var(--recon-space-1-5) var(--recon-space-2);
      border-radius: var(--recon-radius-md);
      border: 1px solid var(--recon-color-border);
      background-color: var(--recon-color-surface);
      font-size: 13px;
      line-height: 1.45;
    }

    .banner-icon-col {
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .banner-icon {
      font-size: 16px;
    }

    .banner-content {
      display: flex;
      flex-direction: column;
      gap: 2px;
      flex: 1;
      min-width: 0;
    }

    .banner-title {
      font-weight: 700;
      color: var(--recon-color-ink);
    }

    .banner-message {
      color: var(--recon-color-slate);
    }

    .banner-actions {
      display: flex;
      align-items: center;
      flex-shrink: 0;
    }

    .banner-action-link,
    .banner-action-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: var(--recon-touch-target-min, 44px);
      padding: 0 var(--recon-space-2);
      font-size: 12px;
      font-weight: 700;
      text-decoration: none;
      border-radius: var(--recon-radius-sm);
      cursor: pointer;
      border: 1px solid transparent;
      background: transparent;
      white-space: nowrap;
      transition: background-color 0.15s ease;
    }

    .banner-action-link:focus-visible,
    .banner-action-btn:focus-visible {
      outline: 2px solid var(--recon-color-primary);
      outline-offset: 2px;
    }

    /* Variant: info */
    .variant-info {
      background-color: #f0f5ff;
      border-color: #adc6ff;
    }
    .variant-info .banner-icon {
      color: var(--recon-color-info);
    }
    .variant-info .banner-action-link,
    .variant-info .banner-action-btn {
      color: var(--recon-color-primary);
      border-color: #adc6ff;
      background-color: #ffffff;
    }
    .variant-info .banner-action-link:hover,
    .variant-info .banner-action-btn:hover {
      background-color: #e6f0ff;
    }

    /* Variant: warning */
    .variant-warning {
      background-color: #fffbe6;
      border-color: #ffe58f;
    }
    .variant-warning .banner-icon {
      color: var(--recon-color-warning);
    }
    .variant-warning .banner-action-link,
    .variant-warning .banner-action-btn {
      color: var(--recon-color-warning);
      border-color: #ffe58f;
      background-color: #ffffff;
    }
    .variant-warning .banner-action-link:hover,
    .variant-warning .banner-action-btn:hover {
      background-color: #fff8d6;
    }

    /* Variant: error */
    .variant-error {
      background-color: #fff2f0;
      border-color: #ffccc7;
    }
    .variant-error .banner-icon {
      color: var(--recon-color-danger);
    }
    .variant-error .banner-message {
      color: #a8071a;
      font-weight: 500;
    }
    .variant-error .banner-action-link,
    .variant-error .banner-action-btn {
      color: var(--recon-color-danger);
      border-color: #ffccc7;
      background-color: #ffffff;
    }
    .variant-error .banner-action-link:hover,
    .variant-error .banner-action-btn:hover {
      background-color: #fff1f0;
    }

    /* Variant: success */
    .variant-success {
      background-color: #f6ffed;
      border-color: #b7eb8f;
    }
    .variant-success .banner-icon {
      color: var(--recon-color-success);
    }
    .variant-success .banner-action-link,
    .variant-success .banner-action-btn {
      color: var(--recon-color-success);
      border-color: #b7eb8f;
      background-color: #ffffff;
    }
    .variant-success .banner-action-link:hover,
    .variant-success .banner-action-btn:hover {
      background-color: #edfadc;
    }

    /* Variant: loading */
    .variant-loading {
      background-color: var(--recon-color-surface);
      border-color: var(--recon-color-border);
    }
    .variant-loading .banner-icon {
      color: var(--recon-color-primary);
    }

    @media (max-width: 600px) {
      .notice-banner {
        flex-direction: column;
        align-items: flex-start;
        gap: var(--recon-space-1);
      }

      .banner-actions {
        width: 100%;
      }

      .banner-action-link,
      .banner-action-btn {
        width: 100%;
      }
    }
  `,
})
export class NoticeBannerComponent {
  readonly variant = input<NoticeBannerVariant>('info');
  readonly title = input<string | null>(null);
  readonly message = input<string | null>(null);
  readonly actionLabel = input<string | null>(null);
  readonly actionRouterLink = input<string | readonly unknown[] | null>(null);

  readonly actionClick = output<void>();

  readonly iconName = computed(() => {
    switch (this.variant()) {
      case 'info':
        return 'info-circle';
      case 'warning':
        return 'exclamation-circle';
      case 'error':
        return 'close-circle';
      case 'success':
        return 'check-circle';
      case 'loading':
        return 'sync';
    }
  });

  readonly ariaRole = computed(() => {
    switch (this.variant()) {
      case 'error':
        return 'alert';
      case 'loading':
        return 'status';
      default:
        return 'region';
    }
  });

  readonly ariaLive = computed(() => {
    return this.variant() === 'loading' || this.variant() === 'error' ? 'polite' : null;
  });

  readonly ariaLabel = computed(() => {
    return this.title() ?? `${this.variant()} notice`;
  });
}
