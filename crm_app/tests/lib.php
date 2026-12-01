<?php
declare(strict_types=1);

/** Tiny assertion helper for the CLI test suite. */
final class RollbackAll extends RuntimeException
{
}

final class T
{
    public static int $pass = 0;
    public static array $failures = [];
    private static string $section = '';

    public static function section(string $name): void
    {
        self::$section = $name;
        echo PHP_EOL, '== ', $name, PHP_EOL;
    }

    public static function ok(bool $cond, string $what, mixed $detail = null): void
    {
        if ($cond) {
            self::$pass++;
            echo '  PASS  ', $what, PHP_EOL;
            return;
        }
        self::fail($what . ($detail !== null ? ' — got ' . json_encode($detail, JSON_UNESCAPED_UNICODE) : ''));
    }

    public static function eq(mixed $expected, mixed $actual, string $what): void
    {
        self::ok($expected == $actual, $what, $expected == $actual ? null : ['expected' => $expected, 'actual' => $actual]);
    }

    public static function fail(string $what): void
    {
        self::$failures[] = self::$section . ': ' . $what;
        echo '  FAIL  ', $what, PHP_EOL;
    }

    public static function summary(): int
    {
        echo PHP_EOL, self::$pass, ' passed, ', count(self::$failures), ' failed', PHP_EOL;
        foreach (self::$failures as $f) {
            echo '  - ', $f, PHP_EOL;
        }
        return self::$failures ? 1 : 0;
    }

    /** Creates a user for a test (inside the rolled-back transaction). */
    public static function user(string $name, string $role, ?int $reportsTo = null, array $extra = []): int
    {
        $roleId = (int)DB::val('SELECT id FROM roles WHERE slug = ?', [$role]);
        return DB::insert('users', array_merge([
            'role_id' => $roleId, 'name' => $name, 'email' => strtolower(str_replace(' ', '.', $name)) . '.' . bin2hex(random_bytes(3)) . '@test.invalid',
            'password_hash' => password_hash(bin2hex(random_bytes(8)), PASSWORD_DEFAULT), 'reports_to' => $reportsTo, 'is_active' => 1, 'in_round_robin' => 0,
        ], $extra));
    }

    private static int $seq = 0;

    /** Creates a lead through the real LeadService. */
    public static function lead(array $data = [], array $opts = []): array
    {
        self::$seq++;
        $mobile = '9' . str_pad((string)(random_int(100000000, 999999999)), 9, '0', STR_PAD_LEFT);
        [$d] = LeadService::clean(array_merge(['full_name' => 'Test Lead ' . self::$seq, 'mobile' => $mobile], $data));
        return LeadService::create($d, array_merge(['method' => 'api'], $opts));
    }

    public static function owner(int $leadId): ?int
    {
        $v = DB::val('SELECT assigned_to FROM leads WHERE id = ?', [$leadId]);
        return $v ? (int)$v : null;
    }
}
