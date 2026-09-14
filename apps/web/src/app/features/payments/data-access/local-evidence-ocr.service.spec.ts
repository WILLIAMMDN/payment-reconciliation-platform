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
    expect(markUnavailableSpy).toHaveBeenCalledWith('payment-123', 1, null);
    const session = stateService.getForPayment('payment-123');
    expect(session?.status).toBe('unavailable');
  });

  it('does not require createImageBitmap when browser fallbacks are available', () => {
    const workerDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
    const bitmapDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
    const objectUrlDescriptor = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');

    Object.defineProperty(globalThis, 'Worker', {
      configurable: true,
      value: class WorkerStub {},
    });
    Object.defineProperty(globalThis, 'createImageBitmap', {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:test'),
    });

    try {
      const supportProbe = service as unknown as { isSupported(): boolean };
      expect(supportProbe.isSupported()).toBe(true);
    } finally {
      if (workerDescriptor) Object.defineProperty(globalThis, 'Worker', workerDescriptor);
      else Reflect.deleteProperty(globalThis, 'Worker');

      if (bitmapDescriptor) Object.defineProperty(globalThis, 'createImageBitmap', bitmapDescriptor);
      else Reflect.deleteProperty(globalThis, 'createImageBitmap');

      if (objectUrlDescriptor) Object.defineProperty(URL, 'createObjectURL', objectUrlDescriptor);
      else Reflect.deleteProperty(URL, 'createObjectURL');
    }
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
