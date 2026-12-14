import { Component, type ReactNode } from 'react';

// review-fix: sebelumnya tidak ada error boundary di atas <Canvas>. Kalau
// WebGL gagal dibuat (browser/GPU tanpa WebGL, driver diblokir, konteks
// ditolak) atau ada error render di luar dunia 3D, React melepas SELURUH tree
// → layar hitam kosong tanpa pesan. Boundary ini menampilkan penjelasan +
// tombol muat ulang. Save di localStorage tidak tersentuh.

export function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

export function FatalScreen({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="credits-overlay" role="alert">
      <div className="credits-panel panel-cut brackets">
        <div className="pc-head">CHAOS SCHOOL LIFE <span className="right">ERROR</span></div>
        <div className="credits-body">
          <p className="credits-role">{title}</p>
          <p className="credits-note">{detail}</p>
        </div>
        <div className="ending-actions">
          <button onClick={() => window.location.reload()}>MUAT ULANG</button>
        </div>
      </div>
    </div>
  );
}

export class FatalErrorBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  state: { error: unknown } = { error: null };
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  componentDidCatch(err: unknown) {
    // eslint-disable-next-line no-console
    console.error('[CSL] fatal render error:', err);
  }
  render() {
    if (this.state.error == null) return this.props.children;
    const msg = String((this.state.error as { message?: unknown })?.message ?? this.state.error);
    const webgl = /webgl|context/i.test(msg) || !hasWebGL();
    return webgl ? (
      <FatalScreen
        title="Browser ini tidak bisa menjalankan grafis 3D (WebGL)."
        detail="Coba buka di Chrome/Edge/Firefox versi terbaru, aktifkan akselerasi hardware, atau pakai perangkat lain. Progres simpananmu tetap aman."
      />
    ) : (
      <FatalScreen
        title="Terjadi kesalahan dan game berhenti."
        detail="Muat ulang halaman untuk mencoba lagi. Progres simpanan terakhir tetap aman."
      />
    );
  }
}
