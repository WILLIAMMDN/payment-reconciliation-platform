import { TestBed } from '@angular/core/testing';
import { ConnectivityService } from './connectivity.service';

describe('ConnectivityService', () => {
  let service: ConnectivityService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ConnectivityService);
  });

  it('should initialize with network state', () => {
    expect(service.isOnline()).toBeDefined();
    expect(service.status()).toBe(service.isOnline() ? 'online' : 'offline');
  });

  it('should react to window offline and online events', () => {
    window.dispatchEvent(new Event('offline'));
    expect(service.isOnline()).toBe(false);
    expect(service.status()).toBe('offline');

    window.dispatchEvent(new Event('online'));
    expect(service.isOnline()).toBe(true);
    expect(service.status()).toBe('online');
  });

  it('should support programmatic mocking via setMockOnline', () => {
    service.setMockOnline(false);
    expect(service.isOnline()).toBe(false);
    expect(service.status()).toBe('offline');

    service.setMockOnline(true);
    expect(service.isOnline()).toBe(true);
    expect(service.status()).toBe('online');
  });
});
