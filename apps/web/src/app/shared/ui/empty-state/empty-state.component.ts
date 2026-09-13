import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NzIconDirective } from 'ng-zorro-antd/icon';

@Component({
  selector: 'app-empty-state',
  standalone: true,
  imports: [RouterLink, NzIconDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="empty-state-card" role="region" [attr.aria-label]="title()">
      <div class="empty-state-icon-wrap" aria-hidden="true">
        <span nz-icon [nzType]="icon()" class="empty-state-icon"></span>
      </div>
      <div class="empty-state-body">
        <h4 class="empty-state-title">{{ title() }}</h4>
        @if (message()) {
          <p class="empty-state-message">{{ message() }}</p>
        }
      </div>
      @if (actionLabel()) {
        <div class="empty-state-actions">
          @if (actionRouterLink()) {
            <a
              [routerLink]="actionRouterLink()"
              class="empty-state-action-link"
              (click)="actionClick.emit()"
            >
              <span>{{ actionLabel() }}</span>
            </a>
          } @else {
            <button
              type="button"
              class="empty-state-action-btn"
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
    .empty-state-card {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: var(--recon-space-5) var(--recon-space-3);
      background-color: var(--recon-color-surface);
      border: 1px dashed var(--recon-color-border);
      border-radius: var(--recon-radius-md);
      gap: var(--recon-space-2);
    }

    .empty-state-icon-wrap {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 48px;
      height: 48px;
      background-color: var(--recon-color-canvas);
      border: 1px solid var(--recon-color-border);
      border-radius: var(--recon-radius-md);
      color: var(--recon-color-slate);
    }

    .empty-state-icon {
      font-size: 24px;
    }

    .empty-state-body {
      display: flex;
      flex-direction: column;
      gap: var(--recon-space-0-5);
      max-width: 440px;
    }

    .empty-state-title {
      margin: 0;
      font-size: 15px;
      font-weight: 700;
      color: var(--recon-color-ink);
      line-height: 1.4;
    }

    .empty-state-message {
      margin: 0;
      font-size: 13px;
      color: var(--recon-color-slate);
      line-height: 1.5;
    }

    .empty-state-actions {
      margin-top: var(--recon-space-1);
    }

    .empty-state-action-link,
    .empty-state-action-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: var(--recon-touch-target-min, 44px);
      padding: 0 var(--recon-space-3);
      font-size: 13px;
      font-weight: 650;
      color: var(--recon-color-primary);
      background-color: var(--recon-color-surface);
      border: 1px solid var(--recon-color-border);
      border-radius: var(--recon-radius-sm);
      text-decoration: none;
      cursor: pointer;
      transition: background-color 0.15s ease, border-color 0.15s ease;
    }

    .empty-state-action-link:hover,
    .empty-state-action-btn:hover {
      background-color: var(--recon-color-canvas);
      border-color: var(--recon-color-primary);
      text-decoration: none;
    }

    .empty-state-action-link:focus-visible,
    .empty-state-action-btn:focus-visible {
      outline: 2px solid var(--recon-color-primary);
      outline-offset: 2px;
    }
  `,
})
export class EmptyStateComponent {
  readonly icon = input<string>('inbox');
  readonly title = input.required<string>();
  readonly message = input<string>('');
  readonly actionLabel = input<string | null>(null);
  readonly actionRouterLink = input<string | readonly unknown[] | null>(null);

  readonly actionClick = output<void>();
}
