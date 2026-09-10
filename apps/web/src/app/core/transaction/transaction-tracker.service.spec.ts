import { TestBed } from '@angular/core/testing';
import { TransactionTrackerService } from './transaction-tracker.service';

describe('TransactionTrackerService', () => {
  let service: TransactionTrackerService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(TransactionTrackerService);
    service.reset();
  });

  it('should initialize with no active operations', () => {
    expect(service.activeOperations()).toBe(0);
    expect(service.hasActiveOperation()).toBe(false);
  });

  it('should track active operations correctly with startOperation release callback', () => {
    const endOp1 = service.startOperation();
    expect(service.activeOperations()).toBe(1);
    expect(service.hasActiveOperation()).toBe(true);

    const endOp2 = service.startOperation();
    expect(service.activeOperations()).toBe(2);
    expect(service.hasActiveOperation()).toBe(true);

    endOp1();
    expect(service.activeOperations()).toBe(1);
    expect(service.hasActiveOperation()).toBe(true);

    // Calling endOp1 multiple times should be idempotent
    endOp1();
    expect(service.activeOperations()).toBe(1);

    endOp2();
    expect(service.activeOperations()).toBe(0);
    expect(service.hasActiveOperation()).toBe(false);
  });
});
