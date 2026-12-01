<?php
declare(strict_types=1);

/**
 * Thin PDO wrapper. Every query uses prepared statements with positional
 * placeholders; identifiers passed to insert()/update() come from code only
 * and are validated against a strict pattern.
 */
final class DB
{
    private static ?PDO $pdo = null;
    private static int $txDepth = 0;

    public static function pdo(): PDO
    {
        if (self::$pdo === null) {
            $c = $GLOBALS['__config']['db'];
            $dsn = sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $c['host'], (int)($c['port'] ?? 3306), $c['name']);
            self::$pdo = new PDO($dsn, $c['user'], $c['pass'], [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES => false,
                PDO::ATTR_STRINGIFY_FETCHES => false,
            ]);
            $offset = (new DateTime('now'))->format('P');
            self::$pdo->exec("SET time_zone = '" . $offset . "'");
            self::$pdo->exec("SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION'");
        }
        return self::$pdo;
    }

    public static function run(string $sql, array $params = []): PDOStatement
    {
        $st = self::pdo()->prepare($sql);
        $st->execute(array_values($params));
        return $st;
    }

    public static function row(string $sql, array $params = []): ?array
    {
        $r = self::run($sql, $params)->fetch();
        return $r === false ? null : $r;
    }

    public static function all(string $sql, array $params = []): array
    {
        return self::run($sql, $params)->fetchAll();
    }

    public static function val(string $sql, array $params = []): mixed
    {
        $v = self::run($sql, $params)->fetchColumn();
        return $v === false ? null : $v;
    }

    public static function col(string $sql, array $params = []): array
    {
        return self::run($sql, $params)->fetchAll(PDO::FETCH_COLUMN);
    }

    public static function pairs(string $sql, array $params = []): array
    {
        return self::run($sql, $params)->fetchAll(PDO::FETCH_KEY_PAIR);
    }

    private static function ident(string $name): string
    {
        if (!preg_match('/^[a-z_][a-z0-9_]*$/i', $name)) {
            throw new InvalidArgumentException('Invalid identifier: ' . $name);
        }
        return '`' . $name . '`';
    }

    public static function insert(string $table, array $data): int
    {
        $cols = array_map([self::class, 'ident'], array_keys($data));
        $sql = 'INSERT INTO ' . self::ident($table) . ' (' . implode(',', $cols) . ') VALUES (' . implode(',', array_fill(0, count($data), '?')) . ')';
        self::run($sql, array_values($data));
        return (int)self::pdo()->lastInsertId();
    }

    public static function update(string $table, array $data, string $where, array $params = []): int
    {
        if (!$data) {
            return 0;
        }
        $sets = [];
        foreach (array_keys($data) as $k) {
            $sets[] = self::ident($k) . ' = ?';
        }
        $sql = 'UPDATE ' . self::ident($table) . ' SET ' . implode(', ', $sets) . ' WHERE ' . $where;
        return self::run($sql, array_merge(array_values($data), array_values($params)))->rowCount();
    }

    /** Runs $fn inside a transaction (nested calls join the outer transaction). */
    public static function tx(callable $fn): mixed
    {
        $pdo = self::pdo();
        if (self::$txDepth === 0) {
            $pdo->beginTransaction();
        }
        self::$txDepth++;
        try {
            $result = $fn();
            self::$txDepth--;
            if (self::$txDepth === 0) {
                $pdo->commit();
            }
            return $result;
        } catch (Throwable $e) {
            self::$txDepth--;
            if (self::$txDepth === 0 && $pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Like tx(), but when it is the outermost transaction and MySQL reports a deadlock or lock
     * wait timeout (two leads at the same instant), the whole transaction is run again, up to
     * $attempts times. Inside another transaction it simply joins it: the outer one decides.
     */
    public static function txRetry(callable $fn, int $attempts = 3): mixed
    {
        if (self::$txDepth > 0) {
            return self::tx($fn);
        }
        for ($i = 1; ; $i++) {
            try {
                return self::tx($fn);
            } catch (PDOException $e) {
                $code = (int)($e->errorInfo[1] ?? 0);
                if ($i >= $attempts || !in_array($code, [1213, 1205], true)) {
                    throw $e;
                }
                usleep(random_int(20000, 80000) * $i);
            }
        }
    }

    public static function inTransaction(): bool
    {
        return self::$txDepth > 0;
    }

    /** Builds "?,?,?" for an IN() list and appends values to $params. */
    public static function in(array $values, array &$params): string
    {
        if (!$values) {
            return 'NULL';
        }
        foreach ($values as $v) {
            $params[] = $v;
        }
        return implode(',', array_fill(0, count($values), '?'));
    }
}
