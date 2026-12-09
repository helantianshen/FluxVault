import type { Instance, Locator } from "./model";
export interface InstanceRepository {
  listInstances(): Promise<Instance[]>;
  findInstance(id: string): Promise<Instance>;
  createInstance(instance: Instance): Promise<void>;
  updateInstance(
    id: string,
    input: { name?: string; enabled?: boolean; credentialsEnc?: string },
  ): Promise<Instance>;
  removeInstance(id: string): Promise<void>;
}

export interface UploadMeta {
  name: string;
  shareURL: string;
  createdAt: string;
}

export interface ObjectStore {
  upload(
    instance: Instance,
    id: string,
    body: ReadableStream<Uint8Array>,
    meta?: UploadMeta,
  ): Promise<{ locator: Locator; size: number }>;
  download(
    instance: Instance,
    locator: Locator,
  ): Promise<ReadableStream<Uint8Array>>;
  delete(instance: Instance, locator: Locator): Promise<void>;
}
