import 'server-only';
import { api } from '@/lib/api';
import type { AttributeDefinition, Category, GstReference } from '@/lib/billing';

export interface CategoryOption {
  id: string;
  name: string;
  /** "Gym equipment / Cardio". */
  path: string;
  parentId: string | null;
  depth: number;
  productCount: number;
}

/** Categories in tree order with their full path (parents first, then children). */
export function categoryTree(categories: Category[]): CategoryOption[] {
  const children = new Map<string | null, Category[]>();
  for (const category of categories) {
    const list = children.get(category.parentId) ?? [];
    list.push(category);
    children.set(category.parentId, list);
  }
  const result: CategoryOption[] = [];
  const walk = (parentId: string | null, prefix: string, depth: number) => {
    for (const category of (children.get(parentId) ?? []).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = prefix ? `${prefix} / ${category.name}` : category.name;
      result.push({
        id: category.id,
        name: category.name,
        path,
        parentId: category.parentId,
        depth,
        productCount: category._count?.products ?? 0,
      });
      walk(category.id, path, depth + 1);
    }
  };
  walk(null, '', 0);
  return result;
}

export async function loadCatalogOptions() {
  const [categories, attributes, reference] = await Promise.all([
    api<Category[]>('/product-categories'),
    api<AttributeDefinition[]>('/product-attributes'),
    api<GstReference>('/reference/gst'),
  ]);
  return { categories: categoryTree(categories), attributes, reference };
}
