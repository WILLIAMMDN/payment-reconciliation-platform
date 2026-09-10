import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { SwUpdate, VersionEvent } from '@angular/service-worker';
import { PwaUpdateService } from './pwa-update.service';
import { TransactionTrackerService } from '../transaction/transaction-tracker.service';

describe('PwaUpdateService', () => {
  let service: PwaUpdateService;
  let tracker: TransactionTrackerService;
  let versionUpdates$: Subject<VersionEvent>;
  let mockSwUpdate: {
    isEnabled: boolean;
    versionUpdates: Subject<VersionEvent>;
    activateUpdate: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    versionUpdates$ = new Subject<VersionEvent>();
    mockSwUpdate = {
      isEnabled: true,
      versionUpdates: versionUpdates$,
      activateUpdate: vi.fn().mockResolvedValue(true),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: SwUpdate, useValue: mockSwUpdate },
        TransactionTrackerService,
      ],
    });

    service = TestBed.inject(PwaUpdateService);
    tracker = TestBed.inject(TransactionTrackerService);
    tracker.reset();
  });

  it('should initialize with updateAvailable = false', () => {
    expect(service.updateAvailable()).toBe(false);
    expect(service.canSafelyReload()).toBe(true);
  });

  it('should set updateAvailable = true when VERSION_READY is emitted', () => {
    versionUpdates$.next({
      type: 'VERSION_READY',
      currentVersion: { hash: 'v1' },
      latestVersion: { hash: 'v2' },
    });

    expect(service.updateAvailable()).toBe(true);
  });

  it('should NOT allow reload when transactionTracker has an active operation', async () => {
    service.setMockUpdateAvailable(true);
    const endOp = tracker.startOperation();

    expect(service.canSafelyReload()).toBe(false);

    const mockReload = vi.fn();
    const result = await service.applyUpdate(mockReload);

    expect(result).toBe(false);
    expect(mockReload).not.toHaveBeenCalled();
    expect(mockSwUpdate.activateUpdate).not.toHaveBeenCalled();

    endOp();
    expect(service.canSafelyReload()).toBe(true);
  });

  it('should activate update and reload when safe', async () => {
    service.setMockUpdateAvailable(true);
    const mockReload = vi.fn();

    const result = await service.applyUpdate(mockReload);

    expect(result).toBe(true);
    expect(mockSwUpdate.activateUpdate).toHaveBeenCalled();
    expect(mockReload).toHaveBeenCalled();
    expect(service.updateAvailable()).toBe(false);
  });
});
