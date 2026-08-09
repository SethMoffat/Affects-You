declare module '*registry-data.mjs' {
  export const REGISTRY: {
    id: string;
    name: string;
    aliases: string[];
    domains: string[];
    products: {
      id: string;
      name: string;
      aliases: string[];
      plans: { id: string; name: string; aliases: string[] }[];
    }[];
    sources: {
      id: string;
      productId?: string;
      label: string;
      url: string;
      kind: string;
    }[];
  }[];
}
