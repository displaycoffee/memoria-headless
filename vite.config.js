/* Packages */
import { cpSync, readdirSync } from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { NodePackageImporter } from 'sass';
import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

/* Paths */
const themePath = fileURLToPath(new URL('.', import.meta.url));
const srcPath = fileURLToPath(new URL('./src', import.meta.url));
const distPath = fileURLToPath(new URL('./dist', import.meta.url));
const memoriaSrcUrl = pathToFileURL(fileURLToPath(new URL('../../../../memoria/src/', import.meta.url))); // memoria (Astro) project, a sibling of wordpress

/* Theme files WordPress needs at runtime, copied into dist so it's a complete theme to upload (root PHP files are added automatically) */
const themeFiles = ['admin', 'assets', 'screenshot.png', 'style.css', 'theme.json'];

/* Vite plugin that fully reloads the page when a theme PHP file changes */
/* Note: the PHP lives outside of root (src), so the theme folder has to be added to the watcher (chokidar doesn't take globs) */
/* Note: memoria's src is outside of root too, so it's also added, otherwise changes to its SCSS don't recompile editor.scss */
const phpReload = () => {
	return {
		name: 'php-reload',
		apply: 'serve',
		configureServer(server) {
			server.watcher.add([themePath, fileURLToPath(memoriaSrcUrl)]);
			server.watcher.on('change', (file) => {
				if (file.endsWith('.php')) server.ws.send({ type: 'full-reload', path: '*' });
			});
		},
	};
};

/* Vite plugin that copies the theme files into dist after a build */
const themeCopy = () => {
	return {
		name: 'theme-copy',
		apply: 'build',
		closeBundle() {
			const phpFiles = readdirSync(themePath).filter((file) => file.endsWith('.php'));
			for (const file of [...phpFiles, ...themeFiles]) {
				cpSync(path.join(themePath, file), path.join(distPath, file), { recursive: true });
			}
		},
	};
};

/* Sass importer for using memoria's styles in the editor */
/* Note: @memoria/ loads from memoria's src, and memoria's own files resolve against memoria's src (not this theme's), so e.g. their @use '_core/styles/_theme' gets memoria's theme */
/* Note: importers run before loadPaths, and relative loads (e.g. @use '_colors') are already resolved next to the file before importers run */
const memoriaImporter = {
	findFileUrl(url, { containingUrl }) {
		if (url.startsWith('@memoria/')) return new URL(url.slice('@memoria/'.length), memoriaSrcUrl);
		const isMemoriaFile = containingUrl?.href.toLowerCase().startsWith(memoriaSrcUrl.href.toLowerCase());
		if (isMemoriaFile && !url.startsWith('@') && !url.includes(':')) return new URL(url, memoriaSrcUrl);
		return null;
	},
};

export default defineConfig({
	root: 'src',
	publicDir: false, // Static theme files (PHP, fonts, style.css) live at the theme root, where WordPress expects them
	envDir: '../',
	plugins: [basicSsl(), phpReload(), themeCopy()],
	server: {
		host: 'localhost',
		port: 3006,
		strictPort: true, // functions-helpers.php loads the dev scripts from this port
		origin: 'https://localhost:3006',
		cors: {
			origin: /^https:\/\/([a-z0-9-]+\.)*ddev\.site$/,
		},
	},
	resolve: {
		tsconfigPaths: true, // Resolve the @/ alias (maps to src) from tsconfig.json paths
	},
	css: {
		preprocessorOptions: {
			scss: {
				loadPaths: [srcPath], // Lets Sass @use files from src without relative paths, e.g. @use '_core/styles/_theme'
				importers: [memoriaImporter, new NodePackageImporter()], // NodePackageImporter resolves pkg: URLs from package exports, e.g. @use 'pkg:@displaycoffee/memoria/mixins'
			},
		},
	},
	build: {
		outDir: '../dist',
		emptyOutDir: true,
		modulePreload: {
			polyfill: false,
		},
		rollupOptions: {
			input: {
				admin: `${srcPath}/admin/admin.ts`,
				editor: `${srcPath}/editor/editor.scss`,
			},
			output: {
				// Fixed names (no hashes) so functions.php can enqueue assets/js/admin.js, assets/css/admin.css, and assets/css/editor.css directly
				assetFileNames: 'assets/[ext]/[name][extname]',
				chunkFileNames: 'assets/js/[name].js',
				entryFileNames: 'assets/js/[name].js',
			},
		},
	},
});
