<?php
// Runs behind Unraid's authenticated webGUI. Its POST guard consumes
// csrf_token before the plugin runs, so also verify the retained form value.
header('Content-Type: application/json');
header('Cache-Control: no-store');
$reply = static function (int $status, string $message): never {
    http_response_code($status);
    exit(json_encode(['ok' => $status === 202, 'message' => $message]));
};

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    $reply(405, 'Use the Check now button.');
}
$state = @parse_ini_file('/var/local/emhttp/var.ini', false, INI_SCANNER_RAW) ?: [];
$token = $_POST['wr_token'] ?? '';
if (!is_string($token) || $token === '' || !hash_equals($state['csrf_token'] ?? '', $token)) {
    $reply(403, 'Refresh the page and try again.');
}
if (($state['mdState'] ?? '') !== 'STARTED') {
    $reply(409, 'The array must be started before checking for updates.');
}

$key = $_POST['key'] ?? '';
if (!is_string($key) || !preg_match('/^[a-f0-9]{64}$/D', $key)) {
    $reply(400, 'Invalid server selection.');
}

// Only accept the opaque selection key. Resolve both command arguments
// from the local discovery snapshot and recheck the saved policy.
$root = '/var/run/within-reason-updater';
foreach (@file("$root/inventory", FILE_IGNORE_NEW_LINES) ?: [] as $row) {
    $item = explode("\t", $row);
    if (count($item) !== 5 || $item[0] !== $key) continue;
    [, $name, $image, $status] = $item;
    if ($status !== 'running' || hash('sha256', "$name\n$image") !== $key ||
        !preg_match('/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/D', $name) ||
        !preg_match('~^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$~D', $image)) {
        $reply(409, 'Only running, updatable containers can be checked.');
    }
    $original = $name === 'within-reason' && in_array($image, [
        'ghcr.io/mawoodmain/within-reason', 'ghcr.io/mawoodmain/within-reason:latest'
    ], true);
    $cfg = @parse_ini_file('/boot/config/plugins/within-reason-updater/within-reason-updater.cfg', false, INI_SCANNER_RAW) ?: [];
    $mode = $cfg[$original ? 'MODE' : "MODE_$key"] ?? 'paused';
    if (!in_array($mode, ['auto', 'monitor'], true)) {
        $reply(409, 'Choose an update policy and apply it first.');
    }

    // The worker takes the same lock again, covering races with cron.
    if (is_file("$root/$key/lock")) {
        $lock = @fopen("$root/$key/lock", 'r');
        if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) {
            $reply(409, 'An update check is already in progress.');
        }
        fclose($lock);
    }
    $worker = '/usr/local/lib/within-reason-updater/instance';
    if (!is_readable($worker)) $reply(503, 'The update worker is unavailable.');
    $args = implode(' ', array_map('escapeshellarg', [$worker, $key, $name, $image]));
    exec("/bin/bash $args check-now </dev/null >/dev/null 2>&1 & echo $!", $output, $code);
    if ($code !== 0 || empty($output[0])) $reply(503, 'Could not start the update check.');
    $reply(202, $mode === 'monitor'
        ? 'Check requested. Monitor mode will only download changes.'
        : 'Check requested. The server will update only when idle.');
}
$reply(404, 'This server is no longer listed. Refresh the page.');
