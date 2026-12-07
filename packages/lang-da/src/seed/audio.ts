import type { KnowledgeNode } from '@lenguage/core';

export function danishA0AudioUrl(id: string): string {
  return `/audio/da/a0-v1/${id}.mp3`;
}

export function danishNodeAudio(node: KnowledgeNode) {
  return {
    url: danishA0AudioUrl(node.id.replaceAll(':', '-')),
    text: node.surfaceForms?.[0] ?? node.display,
  };
}
