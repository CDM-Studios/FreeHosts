<?php
// FreeHosts settings for PHP hosting. `npm run deploy` writes a copy with a fresh setup key.
return [
    // Where the database is kept. Safest outside public_html, for example
    // '/home/YOURUSER/freehosts-data'. The default is protected by an .htaccess file.
    'storage_dir' => __DIR__ . '/storage',

    // Asked for once, when you create the first admin at /admin. Keep it private.
    'setup_key' => 'CHANGE-ME',
];
c