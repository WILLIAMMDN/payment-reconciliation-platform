import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NzIconDirective } from 'ng-zorro-antd/icon';

@Component({
  selector: 'app-reports-page',
  standalone: true,
  imports: [RouterLink, NzIconDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './reports-page.component.html',
  styleUrl: './reports-page.component.css',
})
export class ReportsPageComponent {
  readonly upcomingReports = [
    {
      title: 'Conciliación Bancaria Automatizada',
      description:
        'Cruce automático entre comprobantes de medios digitales y extractos bancarios oficiales.',
      icon: 'bank',
    },
    {
      title: 'Reporte de Arqueos Históricos',
      description:
        'Consolidado de faltantes, sobrantes y cuadres por cajero, fecha y turno operativo.',
      icon: 'file-text',
    },
    {
      title: 'Exportación Contable (SUNAT / Formatos)',
      description: 'Libro de ingresos y asientos contables para declaración tributaria y ERP.',
      icon: 'bar-chart',
    },
  ] as const;
}
