/**
 * Unit tests for intentRecognizer
 */

import { describe, it, expect } from 'vitest';
import { recognizeIntent, detectLanguage } from '../intentRecognizer';

describe('detectLanguage', () => {
    it('should detect Chinese text', () => {
        expect(detectLanguage('青霉素是什么？')).toBe('zh');
        expect(detectLanguage('量子计算的最新研究')).toBe('zh');
    });

    it('should detect English text', () => {
        expect(detectLanguage('What is penicillin?')).toBe('en');
        expect(detectLanguage('research on quantum computing')).toBe('en');
    });

    it('should handle mixed text by majority', () => {
        // Mostly English with a few Chinese chars
        expect(detectLanguage('Tell me about AI')).toBe('en');
        // Mostly Chinese
        expect(detectLanguage('关于人工智能的研究')).toBe('zh');
    });
});

describe('recognizeIntent', () => {
    describe('terminology intent', () => {
        it('should detect "是什么" pattern', () => {
            const intent = recognizeIntent('青霉素是什么？');
            expect(intent.needsTerminology).toBe(true);
            expect(intent.entities).toContain('青霉素');
            expect(intent.language).toBe('zh');
        });

        it('should detect "什么是" pattern', () => {
            const intent = recognizeIntent('什么是深度学习？');
            expect(intent.needsTerminology).toBe(true);
            expect(intent.entities).toContain('深度学习');
        });

        it('should detect "的定义" pattern', () => {
            const intent = recognizeIntent('机器学习的定义');
            expect(intent.needsTerminology).toBe(true);
            expect(intent.entities).toContain('机器学习');
        });

        it('should detect "解释" pattern', () => {
            const intent = recognizeIntent('解释一下量子纠缠');
            expect(intent.needsTerminology).toBe(true);
            expect(intent.entities).toContain('量子纠缠');
        });

        it('should detect English "what is" pattern', () => {
            const intent = recognizeIntent('What is penicillin?');
            expect(intent.needsTerminology).toBe(true);
            expect(intent.entities).toContain('penicillin');
            expect(intent.language).toBe('en');
        });

        it('should detect English "define" pattern', () => {
            const intent = recognizeIntent('Define machine learning');
            expect(intent.needsTerminology).toBe(true);
            expect(intent.entities).toContain('machine learning');
        });

        it('should detect English "meaning of" pattern', () => {
            const intent = recognizeIntent('the meaning of entropy');
            expect(intent.needsTerminology).toBe(true);
            expect(intent.entities).toContain('entropy');
        });
    });

    describe('academic search intent', () => {
        it('should detect "的研究" pattern', () => {
            const intent = recognizeIntent('量子计算的最新研究');
            expect(intent.needsAcademicSearch).toBe(true);
            expect(intent.entities).toContain('量子计算');
        });

        it('should detect "的论文" pattern', () => {
            const intent = recognizeIntent('深度学习的论文');
            expect(intent.needsAcademicSearch).toBe(true);
            expect(intent.entities).toContain('深度学习');
        });

        it('should detect "文献综述" pattern', () => {
            const intent = recognizeIntent('文献综述：基因编辑');
            expect(intent.needsAcademicSearch).toBe(true);
            expect(intent.entities).toContain('基因编辑');
        });

        it('should detect English "papers on" pattern', () => {
            const intent = recognizeIntent('papers on quantum computing');
            expect(intent.needsAcademicSearch).toBe(true);
            expect(intent.entities).toContain('quantum computing');
        });

        it('should detect English "research on" pattern', () => {
            const intent = recognizeIntent('research on CRISPR');
            expect(intent.needsAcademicSearch).toBe(true);
            expect(intent.entities).toContain('CRISPR');
        });

        it('should detect English "literature review" pattern', () => {
            const intent = recognizeIntent('literature review on deep learning');
            expect(intent.needsAcademicSearch).toBe(true);
            expect(intent.entities).toContain('deep learning');
        });
    });

    describe('web search intent', () => {
        it('should detect "最新" keyword', () => {
            const intent = recognizeIntent('最新的AI技术');
            expect(intent.needsWebSearch).toBe(true);
        });

        it('should detect "今天" keyword', () => {
            const intent = recognizeIntent('今天有什么新闻');
            expect(intent.needsWebSearch).toBe(true);
        });

        it('should detect "新闻" keyword', () => {
            const intent = recognizeIntent('量子计算新闻');
            expect(intent.needsWebSearch).toBe(true);
        });

        it('should detect English "latest" keyword', () => {
            const intent = recognizeIntent('latest AI news');
            expect(intent.needsWebSearch).toBe(true);
            expect(intent.language).toBe('en');
        });

        it('should detect English "today" keyword', () => {
            const intent = recognizeIntent('what happened today');
            expect(intent.needsWebSearch).toBe(true);
        });
    });

    describe('compound intents', () => {
        it('should detect both academic and web search', () => {
            const intent = recognizeIntent('量子计算的最新研究');
            expect(intent.needsAcademicSearch).toBe(true);
            expect(intent.needsWebSearch).toBe(true);
        });

        it('should handle intents with high confidence', () => {
            const intent = recognizeIntent('什么是CRISPR？');
            expect(intent.confidence).toBeGreaterThanOrEqual(0.8);
        });
    });

    describe('no intent (plain chat)', () => {
        it('should not trigger any intent for greetings', () => {
            const intent = recognizeIntent('你好');
            expect(intent.needsTerminology).toBe(false);
            expect(intent.needsAcademicSearch).toBe(false);
            expect(intent.needsWebSearch).toBe(false);
        });

        it('should not trigger any intent for simple questions', () => {
            const intent = recognizeIntent('帮我写一首诗');
            expect(intent.needsTerminology).toBe(false);
            expect(intent.needsAcademicSearch).toBe(false);
            expect(intent.needsWebSearch).toBe(false);
        });

        it('should not trigger for very short input', () => {
            const intent = recognizeIntent('a');
            expect(intent.needsTerminology).toBe(false);
            expect(intent.needsAcademicSearch).toBe(false);
            expect(intent.needsWebSearch).toBe(false);
        });
    });

    describe('entity extraction', () => {
        it('should extract entities from terminology queries', () => {
            const intent = recognizeIntent('什么是人工神经网络？');
            expect(intent.entities.length).toBeGreaterThan(0);
            expect(intent.entities).toContain('人工神经网络');
        });

        it('should extract entities from academic queries', () => {
            const intent = recognizeIntent('关于CRISPR基因编辑的研究');
            expect(intent.entities.length).toBeGreaterThan(0);
        });

        it('should not produce empty entities', () => {
            const intent = recognizeIntent('量子计算是什么？');
            for (const entity of intent.entities) {
                expect(entity.length).toBeGreaterThan(0);
            }
        });
    });
});
