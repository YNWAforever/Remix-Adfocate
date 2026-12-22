import { useEffect, useState } from "react";
import type {
  MemoryCreateInput,
  MemoryHubClient,
  MemoryStatusInput,
  MemoryUpdateInput,
  StudioMemory,
} from "@/lib/studio/memory";

export type MemoryHubController = {
  available: boolean;
  loading: boolean;
  error: boolean;
  memories: StudioMemory[];
  refresh: () => Promise<void>;
  create: (input: Omit<MemoryCreateInput, "brandId">) => Promise<StudioMemory>;
  update: (id: string, input: MemoryUpdateInput) => Promise<StudioMemory>;
  setStatus: (id: string, input: MemoryStatusInput) => Promise<StudioMemory>;
  remove: (id: string) => Promise<void>;
};

type Snapshot = { key: string; memories: StudioMemory[]; loading: boolean; error: boolean };

export function useMemoryHub(client: MemoryHubClient | undefined, brandId: string | null | undefined): MemoryHubController {
  const key = brandId === undefined ? "" : brandId ?? "personal";
  const [state, setState] = useState<Snapshot>({ key: "", memories: [], loading: false, error: false });

  useEffect(() => {
    if (!client || brandId === undefined) {
      setState({ key: "", memories: [], loading: false, error: false });
      return;
    }
    let live = true;
    setState(current => ({
      key,
      memories: current.key === key ? current.memories : [],
      loading: true,
      error: false,
    }));
    void client.list(brandId).then(result => {
      if (live) setState({ key, memories: result.memories, loading: false, error: false });
    }).catch(() => {
      if (live) setState({ key, memories: [], loading: false, error: true });
    });
    return () => { live = false; };
  }, [brandId, client, key]);

  async function refresh() {
    if (!client || brandId === undefined) return;
    setState(current => ({
      key,
      memories: current.key === key ? current.memories : [],
      loading: true,
      error: false,
    }));
    try {
      const result = await client.list(brandId);
      setState({ key, memories: result.memories, loading: false, error: false });
    } catch {
      setState(current => ({ ...current, key, loading: false, error: true }));
    }
  }

  async function create(input: Omit<MemoryCreateInput, "brandId">) {
    if (!client || brandId === undefined) throw new Error("memory_unavailable");
    const memory = await client.create({ ...input, brandId });
    setState(current => current.key === key
      ? { ...current, memories: [memory, ...current.memories.filter(item => item.id !== memory.id)] }
      : current);
    return memory;
  }

  async function update(id: string, input: MemoryUpdateInput) {
    if (!client) throw new Error("memory_unavailable");
    const memory = await client.update(id, input);
    setState(current => current.key === key
      ? { ...current, memories: current.memories.map(item => item.id === id ? memory : item) }
      : current);
    return memory;
  }

  async function setStatus(id: string, input: MemoryStatusInput) {
    if (!client) throw new Error("memory_unavailable");
    const memory = await client.setStatus(id, input);
    setState(current => current.key === key
      ? { ...current, memories: current.memories.map(item => item.id === id ? memory : item) }
      : current);
    return memory;
  }

  async function remove(id: string) {
    if (!client) throw new Error("memory_unavailable");
    await client.remove(id);
    setState(current => current.key === key
      ? { ...current, memories: current.memories.filter(item => item.id !== id) }
      : current);
  }

  const ready = Boolean(client) && brandId !== undefined && state.key === key;
  return {
    available: Boolean(client),
    loading: ready ? state.loading : Boolean(client) && brandId !== undefined,
    error: ready && state.error,
    memories: ready ? state.memories : [],
    refresh,
    create,
    update,
    setStatus,
    remove,
  };
}
