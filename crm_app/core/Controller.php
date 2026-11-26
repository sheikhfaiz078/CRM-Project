<?php
declare(strict_types=1);

abstract class Controller
{
    /** Permission(s) required for every action in the controller (any of). */
    protected array $perm = [];

    /** Actions that only accept POST. */
    protected array $postOnly = [];

    public function before(string $action): void
    {
        if ($this->perm) {
            Auth::require(...$this->perm);
        }
        if (in_array($action, $this->postOnly, true) && !is_post()) {
            abort(405, 'This action requires a form submission.');
        }
    }

    protected function render(string $view, array $data = [], array $layout = []): void
    {
        [$module, $name] = array_pad(explode('/', $view, 2), 2, 'index');
        $file = APP_ROOT . '/modules/' . $module . '/views/' . $name . '.php';
        render_view($file, $data, $layout['layout'] ?? 'app', $layout);
    }

    protected function document(string $view, array $data = []): void
    {
        [$module, $name] = explode('/', $view, 2);
        render_view(APP_ROOT . '/modules/' . $module . '/views/' . $name . '.php', $data, 'document');
    }

    /** Renders a partial (no layout) and returns it as JSON for the shared remote modal. */
    protected function modal(string $view, array $data = []): never
    {
        [$module, $name] = explode('/', $view, 2);
        ob_start();
        render_view(APP_ROOT . '/modules/' . $module . '/views/' . $name . '.php', $data, null);
        json_response(['ok' => true, 'html' => ob_get_clean()]);
    }

    /** Runs a domain action and converts business-rule exceptions into JSON errors. */
    protected function attempt(callable $fn): mixed
    {
        try {
            return $fn();
        } catch (DomainException $e) {
            json_fail($e->getMessage());
        }
    }

    protected function requirePost(): void
    {
        if (!is_post()) {
            abort(405);
        }
    }

    protected function id(string $key = 'id'): int
    {
        $id = input_int($key);
        if (!$id || $id < 1) {
            abort(404, 'Record not found.');
        }
        return $id;
    }
}
