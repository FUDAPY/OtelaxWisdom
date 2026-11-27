'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import KnowledgeGraph from '../components/KnowledgeGraph';
import RagPanel from '../components/RagPanel';

export default function HomePage() {
  const router = useRouter();
  const [selectedNode, setSelectedNode] = useState(null);
  const [currentUser, setCurrentUser] = useState(null);
  const [aiHealth, setAiHealth] = useState({ available: false, loading: true, latencyMs: 0 });

  // 1. Verificación obligatoria de autenticación
  useEffect(() => {
    async function verifySession() {
      try {
        const res = await fetch('/api/auth/me');
        if (!res.ok) {
          router.push('/login');
          return;
        }
        const data = await res.json();
        setCurrentUser(data.user);
      } catch {
        router.push('/login');
      }
    }
    verifySession();
  }, [router]);

  // 2. Monitoreo del estado de FreeLLMAPI (/api/health/ai)
  useEffect(() => {
    async function checkAi() {
      try {
        const res = await fetch('/api/health/ai');
        const data = await res.json();
        setAiHealth({
          available: res.ok && data.available,
          loading: false,
          latencyMs: data.latencyMs || 0
        });
      } catch {
        setAiHealth({ available: false, loading: false, latencyMs: 0 });
      }
    }
    checkAi();
    const interval = setInterval(checkAi, 20000);
    return () => clearInterval(interval);
  }, []);

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {}
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('otelax_token');
    }
    router.push('/login');
  };

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-slate-950 font-sans text-slate-100">
      {/* Header Institucional con Estado de IA y Sesión */}
      <header className="flex h-12 w-full shrink-0 items-center justify-between border-b border-slate-800 bg-slate-900 px-4">
        <div className="flex items-center gap-3">
          <div className="flex h-7 w-7 items-center justify-center rounded bg-amber-500 font-mono text-xs font-black text-slate-950">
            OW
          </div>
          <div>
            <h1 className="text-xs font-bold uppercase tracking-wider text-white">
              OtelaxWisdom <span className="font-normal text-slate-400">| Red de Conocimiento Jurídico</span>
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-4 text-xs">
          {/* Badge de Conectividad FreeLLMAPI */}
          <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] ${
            aiHealth.available
              ? 'border-emerald-800/80 bg-emerald-950/40 text-emerald-300'
              : 'border-rose-800/80 bg-rose-950/40 text-rose-300'
          }`}>
            <span className={`h-2 w-2 rounded-full ${aiHealth.available ? 'bg-emerald-500' : 'bg-rose-500 animate-pulse'}`} />
            {aiHealth.loading
              ? 'Verificando FreeLLMAPI...'
              : aiHealth.available
              ? `FreeLLMAPI: Online (${aiHealth.latencyMs}ms)`
              : 'FreeLLMAPI: Desconectado'}
          </div>

          {/* Información del Usuario */}
          {currentUser && (
            <div className="flex items-center gap-2 border-l border-slate-700 pl-3 text-slate-300">
              <span>{currentUser.name || currentUser.email}</span>
              <span className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-amber-400">
                {currentUser.role || 'USER'}
              </span>
            </div>
          )}

          {/* Botón Cerrar Sesión */}
          <button
            onClick={handleLogout}
            className="flex items-center gap-1 rounded border border-rose-800 bg-rose-950/80 px-2.5 py-1 text-xs font-medium text-rose-200 transition hover:bg-rose-900"
          >
            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
            Cerrar Sesión
          </button>
        </div>
      </header>

      {/* Disposición dividida: 70% Grafo Topológico | 30% Panel Forense RAG */}
      <main className="flex flex-1 overflow-hidden">
        {/* Sección izquierda: Grafo de Conocimiento */}
        <section className="relative h-full w-[70%] border-r border-slate-800">
          <KnowledgeGraph
            selectedNode={selectedNode}
            onSelectNode={(node) => setSelectedNode(node)}
          />
        </section>

        {/* Sección derecha: Panel Forense y Búsqueda */}
        <section className="h-full w-[30%]">
          <RagPanel selectedNode={selectedNode} />
        </section>
      </main>
    </div>
  );
}
