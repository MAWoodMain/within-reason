<?php
// Run with php unraid/test-page.php. No Docker, webGUI or PHP extensions needed.
$dir = sys_get_temp_dir() . '/wr-page-' . bin2hex(random_bytes(8));
mkdir($dir, 0700);
$fixtureKey = str_repeat('a', 64);
$state = "$dir/$fixtureKey";
mkdir($state);
try {
    // Render the actual page, redirecting all Unraid paths to fixture files.
    $source = file_get_contents(__DIR__ . '/WithinReasonUpdater.page');
    file_put_contents("$dir/page.php", str_replace([
        "'/boot/config/plugins/within-reason-updater'",
        "'/var/run/within-reason-updater'",
        "'/var/local/emhttp/var.ini'"
    ], ['__DIR__', '__DIR__', "__DIR__ . '/var.ini'"], $source));
    file_put_contents("$dir/inventory", "$fixtureKey\twithin-reason\tghcr.io/mawoodmain/within-reason:latest\trunning\timage name\n");
    file_put_contents("$dir/within-reason-updater.cfg", 'MODE="auto"');
    file_put_contents("$state/history", '<em>history</em>');
    $render = static function (bool $enabled, string ...$expected) use ($dir, $fixtureKey) {
        $var = ['csrf_token' => 'test"token'];
        ob_start();
        include "$dir/page.php";
        $html = ob_get_clean();
        if (!preg_match('/<button[^>]*data-wr-trigger="' . $fixtureKey . '"[^>]*>/', $html, $button) ||
            str_contains($button[0], 'disabled') === $enabled) {
            throw new RuntimeException('Incorrect manual trigger state');
        }
        foreach (['data-csrf="test&quot;token"', '&lt;em&gt;history&lt;/em&gt;', ...$expected] as $expectedText) {
            if (!str_contains($html, $expectedText)) throw new RuntimeException("Missing $expectedText");
        }
    };

    $now = time();
    file_put_contents("$state/status", implode("\n", [
        '2026-01-01 00:00:00', 'Downloading', 'Rooms 0', 'pull', $now - 120, 900,
        'Check <idle>', $now - 100, 'Layers complete 6 of 12'
    ]));
    $lock = fopen("$state/lock", 'w');
    flock($lock, LOCK_EX);
    $render(false, 'aria-current="step">Registry', '15 min timeout', 'Layers complete 6 of 12',
        'quiet for over 90 seconds', 'Check &lt;idle&gt;');
    fclose($lock);
    $render(true, 'The worker ended without reporting a result');
    file_put_contents("$state/status", "2026-01-01 00:00:01\nUp to date\nRooms 0\nsuccess\n");
    $render(true, 'Check &amp; update now', 'aria-current="step">Ready');
    file_put_contents("$dir/within-reason-updater.cfg", 'MODE="paused"');
    $render(false, 'Updates disabled');
    echo "Updater page tests passed.\n";
} finally {
    foreach (glob("$state/*") as $file) unlink($file);
    rmdir($state);
    foreach (glob("$dir/*") as $file) unlink($file);
    rmdir($dir);
}
