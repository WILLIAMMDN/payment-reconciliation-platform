import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NzResultComponent } from 'ng-zorro-antd/result';
import { NzButtonComponent } from 'ng-zorro-antd/button';

@Component({
  selector: 'app-not-found-page',
  standalone: true,
  imports: [RouterLink, NzResultComponent, NzButtonComponent],
  templateUrl: './not-found-page.component.html',
  styleUrl: './not-found-page.component.css',
})
export class NotFoundPageComponent {}
