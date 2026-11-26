import { parseEnv } from './env';

const valid = { DATABASE_URL: 'postgresql://user:pass@localhost:5432/crm_dev' };

describe('parseEnv', () => {
  it('applies safe defaults', () => {
    const env = parseEnv(valid);
    expect(env.NODE_ENV).toBe('development');
    expect(env.PORT).toBe(4000);
    expect(env.CORS_ORIGINS).toEqual(['http://localhost:3000']);
    expect(env.RATE_LIMIT_PER_MINUTE).toBe(120);
  });

  it('splits and trims CORS origins', () => {
    const env = parseEnv({ ...valid, CORS_ORIGINS: 'https://a.example.com, https://b.example.com ,' });
    expect(env.CORS_ORIGINS).toEqual(['https://a.example.com', 'https://b.example.com']);
  });

  it('refuses to start without DATABASE_URL', () => {
    expect(() => parseEnv({})).toThrow(/DATABASE_URL/);
  });

  it('rejects a non-PostgreSQL database URL', () => {
    expect(() => parseEnv({ DATABASE_URL: 'mysql://localhost/db' })).toThrow(/postgresql/);
  });

  it('rejects an invalid port and never echoes values in the error', () => {
    let message = '';
    try {
      parseEnv({ ...valid, PORT: 'not-a-port' });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/PORT/);
    expect(message).not.toContain('pass@localhost');
  });
});
