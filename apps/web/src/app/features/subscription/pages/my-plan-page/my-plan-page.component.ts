import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';

import { EmptyStateComponent } from '../../../../shared/ui/empty-state/empty-state.component';
import { NoticeBannerComponent } from '../../../../shared/ui/notice-banner/notice-banner.component';
import { StatusTagComponent } from '../../../../shared/ui/status-tag/status-tag.component';
import { SubscriptionStore } from '../../data-access/subscription.store';

@Component({
  selector: 'app-my-plan-page',
  standalone: true,
  imports: [EmptyStateComponent, NoticeBannerComponent, StatusTagComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './my-plan-page.component.html',
  styleUrl: './my-plan-page.component.css',
})
export class MyPlanPageComponent {
  private readonly store = inject(SubscriptionStore);

  readonly state = this.store.state;
  readonly overview = this.store.overview;
  readonly errorMessage = this.store.errorMessage;
  readonly subscription = computed(() => this.overview()?.subscription ?? null);
  readonly visibleCapabilities = computed(
    () => this.overview()?.capabilities.filter((item) => item.is_visible) ?? [],
  );
  readonly statusLabel = computed(() => {
    const subscription = this.subscription();
    if (!subscription) {
      return '';
    }
    return subscription.status === 'ACTIVE' && subscription.plan.is_active ? 'Activo' : 'Inactivo';
  });

  retry(): void {
    this.store.reload();
  }
}
