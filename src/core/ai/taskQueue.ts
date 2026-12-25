import { useCallback, useRef, useState } from 'react';
import { AIProviderId, AITask } from '../types';

export function useAITaskQueue() {
  const [tasks, setTasks] = useState<AITask[]>([]);
  const abortControllersRef = useRef<Map<string, AbortController>>(new Map());

  const cancelTask = useCallback((id: string) => {
    const controller = abortControllersRef.current.get(id);
    if (controller) {
      controller.abort();
      abortControllersRef.current.delete(id);
    }
    setTasks((prev) =>
      prev.map((t) => (t.id === id && t.status === 'running' ? { ...t, status: 'cancelled' } : t))
    );
  }, []);

  const runTask = useCallback(
    async <T>(
      meta: {
        title: string;
        titleAr: string;
        category: AITask['category'];
        provider: AIProviderId;
      },
      executor: (ctx: {
        signal: AbortSignal;
        updateProgress: (pct: number) => void;
      }) => Promise<T>
    ): Promise<
      { ok: true; data: T; taskId: string } | { ok: false; cancelled?: boolean; error: string; taskId: string }
    > => {
      const id = `aitask-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const controller = new AbortController();
      abortControllersRef.current.set(id, controller);

      const newTask: AITask = {
        id,
        title: meta.title,
        titleAr: meta.titleAr,
        category: meta.category,
        provider: meta.provider,
        status: 'running',
        progress: 10,
        createdAt: Date.now(),
      };

      setTasks((prev) => [newTask, ...prev.slice(0, 19)]);

      const updateProgress = (pct: number) => {
        const clamped = Math.max(0, Math.min(100, Math.round(pct)));
        setTasks((prev) =>
          prev.map((t) => (t.id === id && t.status === 'running' ? { ...t, progress: clamped } : t))
        );
      };

      try {
        const data = await executor({ signal: controller.signal, updateProgress });
        abortControllersRef.current.delete(id);
        setTasks((prev) =>
          prev.map((t) => (t.id === id ? { ...t, status: 'completed', progress: 100 } : t))
        );
        return { ok: true, data, taskId: id };
      } catch (err) {
        abortControllersRef.current.delete(id);
        const isAbort =
          controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError');
        const message = err instanceof Error ? err.message : 'AI task failed';
        setTasks((prev) =>
          prev.map((t) =>
            t.id === id
              ? { ...t, status: isAbort ? 'cancelled' : 'failed', error: isAbort ? undefined : message }
              : t
          )
        );
        return {
          ok: false,
          cancelled: isAbort,
          error: isAbort ? 'Cancelled' : message,
          taskId: id,
        };
      }
    },
    []
  );

  const activeTask = tasks.find((t) => t.status === 'running') ?? null;

  return {
    tasks,
    activeTask,
    runTask,
    cancelTask,
  };
}
