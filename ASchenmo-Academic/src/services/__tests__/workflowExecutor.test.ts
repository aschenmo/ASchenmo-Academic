import { describe, expect, it } from 'vitest';
import type { Workflow, WorkflowNode } from '../../types/orchestrator';
import { resolveDataMapping } from '../workflowExecutor';

function createNode(overrides: Partial<WorkflowNode>): WorkflowNode {
    return {
        id: overrides.id ?? 'node-id',
        type: overrides.type ?? 'tool',
        name: overrides.name ?? 'Node',
        tool: overrides.tool ?? 'web_search',
        params: overrides.params ?? {},
        position: overrides.position ?? { x: 0, y: 0 },
        execution: overrides.execution ?? { mode: 'sync', timeout: 30, retries: 0 },
        output: overrides.output ?? { format: 'json', display: 'inline' },
        outputVariable: overrides.outputVariable,
        status: overrides.status ?? 'pending',
        result: overrides.result,
        error: overrides.error,
    };
}

function createWorkflow(nodes: WorkflowNode[], edges: Workflow['edges'] = []): Workflow {
    return {
        id: 'wf-test',
        name: 'Workflow Test',
        description: '',
        nodes,
        edges,
        config: {
            defaultModel: 'deepseek-v3',
            maxConcurrency: 2,
            timeout: 60,
            errorHandling: 'continue',
        },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        version: 1,
    };
}

describe('resolveDataMapping', () => {
    it('resolves {{node-id.output.field}} and keeps object type for exact matches', () => {
        const sourceNode = createNode({
            id: 'node-1',
            name: 'Search',
            outputVariable: 'paper_list',
            result: {
                items: [{ title: 'Paper A' }],
                meta: { total: 1 },
            },
        });

        const targetNode = createNode({
            id: 'node-2',
            name: 'Agent',
            params: {
                total: '{{node-1.output.meta.total}}',
                rawItems: '{{node-1.output.items}}',
                inline: '共 {{node-1.output.meta.total}} 篇论文',
                byAlias: '{{paper_list.meta.total}}',
            },
        });

        const workflow = createWorkflow([sourceNode, targetNode], [{ id: 'e1', source: 'node-1', target: 'node-2', edgeType: 'data' }]);
        const completedResults = new Map<string, unknown>([
            [
                'node-1',
                {
                    items: [{ title: 'Paper A' }],
                    meta: { total: 1 },
                },
            ],
        ]);

        const resolved = resolveDataMapping(workflow, targetNode, completedResults);
        expect(resolved.total).toBe(1);
        expect(resolved.byAlias).toBe(1);
        expect(resolved.rawItems).toEqual([{ title: 'Paper A' }]);
        expect(resolved.inline).toBe('共 1 篇论文');
    });

    it('applies edge dataMapping with output prefix and supports falsy upstream results', () => {
        const sourceNode = createNode({ id: 'node-3', name: 'Counter', outputVariable: 'counter' });
        const targetNode = createNode({ id: 'node-4', name: 'Next', params: {} });
        const workflow = createWorkflow(
            [sourceNode, targetNode],
            [
                {
                    id: 'e2',
                    source: 'node-3',
                    target: 'node-4',
                    edgeType: 'data',
                    dataMapping: {
                        value: '{{node-3.output.count}}',
                        plain: 'ok',
                    },
                },
            ],
        );

        const completedResults = new Map<string, unknown>([['node-3', { count: 0 }]]);
        const resolved = resolveDataMapping(workflow, targetNode, completedResults);

        expect(resolved.value).toBe(0);
        expect(resolved.plain).toBe('ok');
    });
});
