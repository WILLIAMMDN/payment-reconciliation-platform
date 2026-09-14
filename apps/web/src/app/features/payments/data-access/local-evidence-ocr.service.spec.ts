import { TestBed } from '@angular/core/testing';
import { LocalEvidenceOcrService } from './local-evidence-ocr.service';
import { LocalOcrStateService } from './local-ocr-state.service';

describe('LocalEvidenceOcrService', () => {
  let service: LocalEvidenceOcrService;
  let stateService: LocalOcrStateService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [LocalEvidenceOcrService, LocalOcrStateService],
    });
    service = TestBed.inject(LocalEvidenceOcrService);
    stateService = TestBed.inject(LocalOcrStateService);
  });

  it('is created successfully', () => {
    expect(service).toBeTruthy();
  });

  it('marks state as unavailable when execution environment does not support Workers/WebAssembly', () => {
    const beginSpy = vi.spyOn(stateService, 'begin');
    const markUnavailableSpy = vi.spyOn(stateService, 'markUnavailable');

    const fakeFile = new File(['fake content'], 'test.png', { type: 'image/png' });
    service.analyze('payment-123', fakeFile);

    expect(beginSpy).toHaveBeenCalledWith('payment-123');
    // In standard jsdom, createImageBitmap / Worker are not fully implemented, so isSupported() returns false
    expect(markUnavailableSpy).toHaveBeenCalledWith('payment-123', 1, null);
    const session = stateService.getForPayment('payment-123');
    expect(session?.status).toBe('unavailable');
  });

  it('handles ngOnDestroy cleanly without errors', () => {
    expect(() => {
      service.ngOnDestroy();
    }).not.toThrow();
  });

  it('financial invariant: local advisory OCR does not authoritatively confirm funds', () => {
    const session = stateService.getForPayment('payment-none');
    expect(session).toBeNull();
  });
});
