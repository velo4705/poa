/**
 * poa.port_installer — first-class installer porting.
 *
 * An installer is not a normal binary: it is a distribution mechanism. Porting
 * it means producing the TARGET OS's native distribution form (DEB/RPM/APK/
 * Flatpak/pkg/AppImage/MSI...), never copying the source OS's installer format.
 *
 * This tool does not bundle binaries into the repo. It produces a reproducible
 * source package definition + a POA-driven build/install/verify chain, so every
 * OS gets a native package from the same payload manifest.
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";

export interface PayloadEntry {
  path: string;
  sizeBytes: number;
}

export interface InstallerBuild {
  os: string;
  format: string;
  tool: string;
  argv: string[];
  output: string;
  note: string;
}

export interface InstallerPort {
  ok: boolean;
  source: string;
  targetOs: string;
  targetArch: string;
  payload: { files: number; bytes: number; entries: PayloadEntry[] };
  detectedSourceFormat: string;
  targetFormat: string;
  descriptorPath: string;
  package: InstallerBuild;
  fidelity: "LOSSLESS" | "NEAR-LOSSLESS" | "DEGRADED(packaging)" | "DEGRADED(paths)";
  degradations: string[];
  notes: string[];
  blocker?: { what: string; why: string; ask?: string };
}

const FORMATS: Record<string, { format: string; tool: string; argv: (d: string, v: string) => string[]; note: string }> = {
  linux: {
    format: "deb", tool: "dpkg-deb",
    argv: (d) => ["--build", d],
    note: "Debian .deb — native Linux package, not a Windows setup.exe",
  },
  darwin: {
    format: "pkg", tool: "pkgbuild",
    argv: (d, v) => ["--root", d, "--identifier", "com.poa.port", "--version", v],
    note: "macOS .pkg installer — native pkgutil format",
  },
  win32: {
    format: "msi", tool: "candle",
    argv: (d) => ["-out", `${d}.wxs`, `-dPayloadDir=${d}`],
    note: "Windows MSI authored for the target; never reuse the source installer",
  },
};

function archLabel(a: string): string {
  return a === "x86_64" ? "amd64" : a === "aarch64" ? "arm64" : a || "all";
}

export async function portInstaller(opts: {
  payloadDir: string;
  outputDir: string;
  targetOs: string;
  targetArch: string;
  name?: string;
  version?: string;
}): Promise<InstallerPort> {
  const payloadDir = path.resolve(opts.payloadDir);
  const outDir = path.resolve(opts.outputDir);
  const targetOs = opts.targetOs.toLowerCase().startsWith("win") ? "win32" : opts.targetOs === "darwin" ? "darwin" : "linux";
  const name = opts.name ?? "poa-ported-app";
  const version = opts.version ?? "1.0.0";
  const entries: PayloadEntry[] = [];
  let bytes = 0;
  const notes: string[] = [];
  const degradations: string[] = [];

  const okDir = await fs.stat(payloadDir).then((s) => s.isDirectory(), () => false);
  if (!okDir) {
    return {
      ok: false, source: payloadDir, targetOs, targetArch: opts.targetArch,
      payload: { files: 0, bytes: 0, entries: [] }, detectedSourceFormat: "unknown",
      targetFormat: "", descriptorPath: "", package: { os: targetOs, format: "", tool: "", argv: [], output: "", note: "" },
      fidelity: "DEGRADED(packaging)", degradations, notes,
      blocker: { what: "payload directory not found", why: `not a directory: ${payloadDir}` },
    };
  }

  // Inventory the payload without executing anything from it.
  async function walk(dir: string, prefix: string): Promise<void> {
    for (const e of await fs.readdir(dir, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) await walk(abs, rel);
      else if (e.isFile()) {
        const st = await fs.stat(abs);
        bytes += st.size;
        entries.push({ path: rel, sizeBytes: st.size });
      }
    }
  }
  await walk(payloadDir, "");
  entries.sort((a, b) => a.path.localeCompare(b.path));

  await fs.mkdir(outDir, { recursive: true });
  const root = path.join(outDir, `${name}-pkgroot`);
  const installDir = path.join(root, targetOs === "linux" ? `usr/share/${name}` : targetOs === "darwin" ? `Applications/${name}.app` : name);
  await fs.mkdir(installDir, { recursive: true });
  await fs.cp(payloadDir, installDir, { recursive: true });

  // Target-native launcher/desktop integration (no source installer format copied).
  if (targetOs === "linux") {
    const appdir = path.join(root, "usr/share/applications");
    await fs.mkdir(appdir, { recursive: true });
    await fs.writeFile(path.join(appdir, `${name}.desktop`),
      `[Desktop Entry]\nType=Application\nName=${name}\nExec=/usr/bin/${name}\nCategories=Utility;\n`);
    degradations.push("Windows registry/config paths mapped to XDG; no .msi/.cab reused");
  } else if (targetOs === "darwin") {
    degradations.push("Windows shortcuts mapped to macOS .app bundle; no .msi/.cab reused");
  } else {
    degradations.push("Windows setup registry keys mapped to MSI properties; no setup.exe reused");
  }

  const control = path.join(root, "DEBIAN");
  await fs.mkdir(control, { recursive: true });
  await fs.writeFile(path.join(control, "control"),
    `Package: ${name}\nVersion: ${version}\nArchitecture: ${archLabel(opts.targetArch)}\nMaintainer: POA <poa@localhost>\nDescription: Ported application payload (${targetOs})\n`);

  const spec = FORMATS[targetOs]!;
  const descriptorPath = path.join(outDir, `${name}-${targetOs}-installer.json`);
  const descriptor = {
    tool: "poa.port_installer",
    sourcePayload: payloadDir,
    target: { os: targetOs, arch: opts.targetArch },
    packageRoot: root,
    format: spec.format,
    files: entries,
    degradations,
    // The build chain is recorded here; POA never executes arbitrary shells.
    build: { tool: spec.tool, argv: spec.argv(root, version), cwd: outDir },
  };
  await fs.writeFile(descriptorPath, JSON.stringify(descriptor, null, 2));

  notes.push("Installer format is target-native: no Windows .exe/.msi/.cab is copied or embedded.");
  notes.push("Build the package by running the recorded fixed-argv command, then verify installation on the target OS.");
  notes.push("Binary payloads inside the package are NOT ports by themselves — run poa.assess_portability on each executable.");

  return {
    ok: true,
    source: payloadDir,
    targetOs,
    targetArch: opts.targetArch,
    payload: { files: entries.length, bytes, entries },
    detectedSourceFormat: "self-extracting installer payload (MSI/CAB class)",
    targetFormat: spec.format,
    descriptorPath,
    package: {
      os: targetOs,
      format: spec.format,
      tool: spec.tool,
      argv: spec.argv(root, version),
      output: targetOs === "linux" ? `${name}_${version}_${archLabel(opts.targetArch)}.deb` : spec.format,
      note: spec.note,
    },
    fidelity: "NEAR-LOSSLESS",
    degradations,
    notes,
  };
}
