import {
  ChangeDetectionStrategy,
  Component,
  Input,
  computed,
  inject,
} from '@angular/core';
import { Router } from '@angular/router';
import { NzIconDirective } from 'ng-zorro-antd/icon';

import { FastReceiptOcrService } from '../../data-access/fast-receipt-ocr.service';
import { ExtractedReceiptResult } from '../../domain/generic-receipt-extractor';

@Component({
  selector: 'app-fast-ocr-card',
  standalone: true,
  imports: [NzIconDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './fast-ocr-card.component.html',
  styleUrl: './fast-ocr-card.component.css',
})
export class FastOcrCardComponent {
  private readonly fastOcr = inject(FastReceiptOcrService);
  private readonly router = inject(Router);

  @Input({ required: true }) paymentId!: string;
  @Input() previewUrl: string | null | undefined = null;
  @Input() evidenceId?: string | null = null;

  readonly session = computed(() => this.fastOcr.getSession(this.paymentId));
  readonly status = computed(() => this.session()?.status ?? 'idle');
  readonly result = computed<ExtractedReceiptResult | undefined>(() => this.session()?.result);

  formatAmount(amount?: string, currency?: string): string {
    if (!amount) return 'No detectado';
    const symbol = currency === 'USD' ? '$' : 'S/';
    return `${symbol} ${amount}`;
  }

  formatMethod(method?: string): string {
    if (!method) return 'No detectado';
    if (method === 'YAPE') return 'Yape';
    if (method === 'PLIN') return 'Plin';
    if (method === 'BANK_TRANSFER') return 'Transferencia';
    return method;
  }

  navigateToReview(): void {
    if (this.evidenceId) {
      void this.router.navigate([
        '/payments',
        this.paymentId,
        'evidence',
        this.evidenceId,
        'review',
      ]);
    } else {
      void this.router.navigate(['/payments', this.paymentId]);
    }
  }
}
