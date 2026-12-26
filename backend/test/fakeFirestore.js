const isPlainObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function deepMerge(target, source) {
  const merged = { ...target };
  for (const [key, value] of Object.entries(source)) {
    merged[key] = isPlainObject(value) && isPlainObject(target[key])
      ? deepMerge(target[key], value)
      : value;
  }
  return merged;
}

class DocRef {
  constructor(store, collection, id) {
    this.store = store;
    this.collection = collection;
    this.id = id;
  }

  get docs() {
    return this.store.collectionData(this.collection);
  }

  async get() {
    const data = this.docs.get(this.id);
    return { id: this.id, exists: data !== undefined, data: () => data };
  }

  async set(data, options = {}) {
    const existing = this.docs.get(this.id);
    this.docs.set(this.id, options.merge && existing ? deepMerge(existing, data) : { ...data });
  }

  async delete() {
    this.docs.delete(this.id);
  }
}

class Query {
  constructor(store, collection, filters = [], max = Infinity) {
    this.store = store;
    this.collection = collection;
    this.filters = filters;
    this.max = max;
  }

  where(field, op, value) {
    if (op !== '==') throw new Error(`Unsupported operator ${op}`);
    return new Query(this.store, this.collection, [...this.filters, [field, value]], this.max);
  }

  limit(max) {
    return new Query(this.store, this.collection, this.filters, max);
  }

  async get() {
    const docs = [...this.store.collectionData(this.collection).entries()]
      .filter(([, data]) => this.filters.every(([field, value]) => data[field] === value))
      .slice(0, this.max)
      .map(([id, data]) => ({
        id,
        data: () => data,
        ref: new DocRef(this.store, this.collection, id),
      }));
    return { docs, empty: docs.length === 0, size: docs.length };
  }
}

class CollectionRef extends Query {
  doc(id) {
    return new DocRef(this.store, this.collection, id ?? `auto-${++this.store.nextId}`);
  }
}

export class FakeFirestore {
  constructor() {
    this.reset();
  }

  reset() {
    this.collections = new Map();
    this.nextId = 0;
  }

  collectionData(name) {
    if (!this.collections.has(name)) this.collections.set(name, new Map());
    return this.collections.get(name);
  }

  collection(name) {
    return new CollectionRef(this, name);
  }

  batch() {
    const writes = [];
    return {
      set: (ref, data) => writes.push(() => ref.set(data)),
      delete: (ref) => writes.push(() => ref.delete()),
      commit: async () => {
        for (const write of writes) await write();
      },
    };
  }

  seed(collection, id, data) {
    this.collectionData(collection).set(id, data);
  }

  read(collection, id) {
    return this.collectionData(collection).get(id);
  }

  all(collection) {
    return [...this.collectionData(collection).values()];
  }
}
