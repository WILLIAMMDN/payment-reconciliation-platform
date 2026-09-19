import { ChangeDetectionStrategy, Component, HostBinding, input } from '@angular/core';

export type StatusTagTone = 'success' | 'neutral' | 'warning' | 'danger' | 'info' | 'primary';
export type StatusTagSize = 'sm' | 'md';

@Component({
  selector: 'app-status-tag',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="status-tag">{{ label() }}</span>`,
  styleUrl: './status-tag.component.css',
})
export class StatusTagComponent {
  readonly label = input.required<string>();
  readonly tone = input<StatusTagTone>('neutral');
  readonly size = input<StatusTagSize>('sm');

  @HostBinding('class')
  get hostClass(): string {
    return `tone-${this.tone()} size-${this.size()}`;
  }
}
