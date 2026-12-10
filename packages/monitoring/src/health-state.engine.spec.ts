import { IncidentStatus, MonitorStatus } from '@watchtower/database';
import { computeHealthTransition } from './health-state.engine';

describe('HealthStateEngine transition logic', () => {
  it('requires consecutive failures to reach failureThreshold before transitioning to DOWN', () => {
    const initial = {
      status: MonitorStatus.UP,
      failureThreshold: 3,
      recoveryThreshold: 2,
      consecutiveFailures: 0,
      consecutiveSuccesses: 5,
    };

    const fail1 = computeHealthTransition(initial, false);
    expect(fail1.nextStatus).toBe(MonitorStatus.UP);
    expect(fail1.consecutiveFailures).toBe(1);
    expect(fail1.shouldOpenIncident).toBe(false);

    const fail2 = computeHealthTransition(
      { ...initial, consecutiveFailures: 1, consecutiveSuccesses: 0 },
      false,
    );
    expect(fail2.nextStatus).toBe(MonitorStatus.UP);
    expect(fail2.consecutiveFailures).toBe(2);
    expect(fail2.shouldOpenIncident).toBe(false);

    const fail3 = computeHealthTransition(
      { ...initial, consecutiveFailures: 2, consecutiveSuccesses: 0 },
      false,
    );
    expect(fail3.nextStatus).toBe(MonitorStatus.DOWN);
    expect(fail3.statusChanged).toBe(true);
    expect(fail3.shouldOpenIncident).toBe(true);
    expect(fail3.shouldUpdateIncident).toBe(false);
  });

  it('prevents duplicate open incident flags during continued DOWN checks', () => {
    const alreadyDown = {
      status: MonitorStatus.DOWN,
      failureThreshold: 3,
      recoveryThreshold: 2,
      consecutiveFailures: 3,
      consecutiveSuccesses: 0,
    };

    const fail4 = computeHealthTransition(alreadyDown, false);
    expect(fail4.nextStatus).toBe(MonitorStatus.DOWN);
    expect(fail4.shouldOpenIncident).toBe(false);
    expect(fail4.shouldUpdateIncident).toBe(true);
    expect(IncidentStatus.OPEN).toBe('OPEN');
  });

  it('requires recoveryThreshold consecutive successes before recovering to UP', () => {
    const downState = {
      status: MonitorStatus.DOWN,
      failureThreshold: 3,
      recoveryThreshold: 2,
      consecutiveFailures: 4,
      consecutiveSuccesses: 0,
    };

    const ok1 = computeHealthTransition(downState, true);
    expect(ok1.nextStatus).toBe(MonitorStatus.DOWN);
    expect(ok1.consecutiveSuccesses).toBe(1);
    expect(ok1.shouldResolveIncident).toBe(false);

    const ok2 = computeHealthTransition(
      { ...downState, consecutiveFailures: 0, consecutiveSuccesses: 1 },
      true,
    );
    expect(ok2.nextStatus).toBe(MonitorStatus.UP);
    expect(ok2.statusChanged).toBe(true);
    expect(ok2.shouldResolveIncident).toBe(true);
  });

  it('transitions directly from PENDING to UP on first successful check', () => {
    const pendingState = {
      status: MonitorStatus.PENDING,
      failureThreshold: 3,
      recoveryThreshold: 2,
      consecutiveFailures: 0,
      consecutiveSuccesses: 0,
    };

    const ok1 = computeHealthTransition(pendingState, true);
    expect(ok1.nextStatus).toBe(MonitorStatus.UP);
    expect(ok1.statusChanged).toBe(true);
    expect(ok1.shouldResolveIncident).toBe(false);
  });
});
