import { describe, expect, test } from 'bun:test';
import { HealthController } from '../src/health/health.controller';

describe('HealthController', () => {
  test('returns raw health JSON with status, timestamp and service', () => {
    const controller = new HealthController();
    const response = controller.getHealth();

    expect(response.status).toBe('ok');
    expect(response.service).toBe('cropbridge-api');
    expect(Number.isNaN(Date.parse(response.timestamp))).toBe(false);
    expect(Object.keys(response).sort()).toEqual(['service', 'status', 'timestamp']);
  });

  test('timestamp is a fresh ISO 8601 UTC string', () => {
    const before = Date.now();
    const { timestamp } = new HealthController().getHealth();
    const after = Date.now();

    expect(timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    const parsed = Date.parse(timestamp);
    expect(parsed).toBeGreaterThanOrEqual(before);
    expect(parsed).toBeLessThanOrEqual(after);
  });
});
