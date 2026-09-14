import { ChangeDetectionStrategy, Component, Input, computed, inject } from '@angular/core';
import { NzIconDirective } from 'ng-zorro-antd/icon';

import { LocalOcrStateService } from '../../data-access/local-ocr-state.service';

@Component({
  selector: 'app-local-ocr-status',
  standalone: true,
  imports: [NzIconDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './local-ocr-status.component.html',
  styleUrl: './local-ocr-status.component.css',
})
export class LocalOcrStatusComponent {
  private readonly state = inject(LocalOcrStateService);

  @Input({ required: true }) paymentId = '';

  readonly session = computed(() => this.state.getForPayment(this.paymentId));

  formatAmount(amount: string, currency: string | undefined): string {
    return `${currency === 'USD' ? '$' : 'S/'} ${amount}`;
  }

  formatMethod(method: string): string {
    if (method === 'YAPE') return 'Yape';
    if (method === 'PLIN') return 'Plin';
    if (method === 'BANK_TRANSFER') return 'Transferencia bancaria';
    return method;
  }
}
