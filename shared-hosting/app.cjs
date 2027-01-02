// What cPanel's "Setup Node.js App" starts. Its loader uses require(), which cannot load the server itself.
import('./dist/server.js');
