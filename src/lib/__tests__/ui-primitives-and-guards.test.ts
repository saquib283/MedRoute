import fs from 'fs';
import path from 'path';
import { attachUnsavedChangesGuard } from '@/lib/hooks/useUnsavedChangesGuard';
import { resolveNextActiveOptionIndex } from '@/lib/ui/combobox';
import { acceptTreatmentPlanMutationSchema } from '@/lib/validation/lifecycle-schemas';

describe('Task 1: UI Primitives, Keyboard Comboboxes & Unsaved Changes Guard', () => {
  describe('attachUnsavedChangesGuard', () => {
    it('does not register a beforeunload listener when clean (isDirty = false)', () => {
      const addEventListener = jest.fn();
      const removeEventListener = jest.fn();

      const cleanup = attachUnsavedChangesGuard(
        { addEventListener, removeEventListener },
        false
      );

      expect(addEventListener).not.toHaveBeenCalled();
      cleanup();
      expect(removeEventListener).not.toHaveBeenCalled();
    });

    it('registers beforeunload when dirty, prevents default and sets returnValue, and cleans up', () => {
      const listeners = new Map<string, Set<(event: BeforeUnloadEvent) => void>>();
      const addEventListener = jest.fn(
        (type: 'beforeunload', listener: (event: BeforeUnloadEvent) => void) => {
          if (!listeners.has(type)) listeners.set(type, new Set());
          listeners.get(type)!.add(listener);
        }
      );
      const removeEventListener = jest.fn(
        (type: 'beforeunload', listener: (event: BeforeUnloadEvent) => void) => {
          listeners.get(type)?.delete(listener);
        }
      );

      const cleanup = attachUnsavedChangesGuard(
        { addEventListener, removeEventListener },
        true,
        'Unsaved clinical notes will be lost.'
      );

      expect(addEventListener).toHaveBeenCalledTimes(1);
      expect(addEventListener).toHaveBeenCalledWith('beforeunload', expect.any(Function));

      const registeredHandler = Array.from(listeners.get('beforeunload') ?? [])[0];
      expect(registeredHandler).toBeDefined();

      const preventDefault = jest.fn();
      const mockEvent = {
        preventDefault,
        returnValue: undefined as unknown as string,
      } as unknown as BeforeUnloadEvent;

      registeredHandler(mockEvent);
      expect(preventDefault).toHaveBeenCalledTimes(1);
      expect(mockEvent.returnValue).toBe('Unsaved clinical notes will be lost.');

      cleanup();
      expect(removeEventListener).toHaveBeenCalledTimes(1);
      expect(removeEventListener).toHaveBeenCalledWith('beforeunload', registeredHandler);
      expect(listeners.get('beforeunload')?.size).toBe(0);
    });

    it('defaults returnValue to empty string when no custom message is supplied', () => {
      let handler: ((event: BeforeUnloadEvent) => void) | undefined;
      const cleanup = attachUnsavedChangesGuard(
        {
          addEventListener: (_type, listener) => {
            handler = listener;
          },
          removeEventListener: jest.fn(),
        },
        true
      );

      const preventDefault = jest.fn();
      const mockEvent = {
        preventDefault,
        returnValue: 'initial',
      } as unknown as BeforeUnloadEvent;

      handler?.(mockEvent);
      expect(preventDefault).toHaveBeenCalledTimes(1);
      expect(mockEvent.returnValue).toBe('');
      cleanup();
    });
  });

  describe('resolveNextActiveOptionIndex', () => {
    it('returns -1 for empty lists or when all options are disabled', () => {
      expect(
        resolveNextActiveOptionIndex({ currentIndex: -1, count: 0, key: 'ArrowDown' })
      ).toBe(-1);
      expect(
        resolveNextActiveOptionIndex({
          currentIndex: 0,
          count: 3,
          key: 'ArrowDown',
          isDisabled: () => true,
        })
      ).toBe(-1);
      expect(
        resolveNextActiveOptionIndex({
          currentIndex: 0,
          count: 3,
          key: 'Home',
          isDisabled: () => true,
        })
      ).toBe(-1);
    });

    it('handles ArrowDown from -1 and wraps cleanly at the end', () => {
      expect(
        resolveNextActiveOptionIndex({ currentIndex: -1, count: 4, key: 'ArrowDown' })
      ).toBe(0);
      expect(
        resolveNextActiveOptionIndex({ currentIndex: 1, count: 4, key: 'ArrowDown' })
      ).toBe(2);
      expect(
        resolveNextActiveOptionIndex({ currentIndex: 3, count: 4, key: 'ArrowDown' })
      ).toBe(0);
    });

    it('handles ArrowUp from -1 and wraps cleanly at the start', () => {
      expect(
        resolveNextActiveOptionIndex({ currentIndex: -1, count: 4, key: 'ArrowUp' })
      ).toBe(3);
      expect(
        resolveNextActiveOptionIndex({ currentIndex: 2, count: 4, key: 'ArrowUp' })
      ).toBe(1);
      expect(
        resolveNextActiveOptionIndex({ currentIndex: 0, count: 4, key: 'ArrowUp' })
      ).toBe(3);
    });

    it('handles Home and End keys', () => {
      expect(
        resolveNextActiveOptionIndex({ currentIndex: 2, count: 5, key: 'Home' })
      ).toBe(0);
      expect(
        resolveNextActiveOptionIndex({ currentIndex: 2, count: 5, key: 'End' })
      ).toBe(4);
    });

    it('skips disabled options for ArrowDown, ArrowUp, Home, and End', () => {
      const isDisabled = (idx: number) => idx === 0 || idx === 2 || idx === 4;
      // Enabled indices: 1, 3
      expect(
        resolveNextActiveOptionIndex({ currentIndex: -1, count: 5, key: 'ArrowDown', isDisabled })
      ).toBe(1);
      expect(
        resolveNextActiveOptionIndex({ currentIndex: 1, count: 5, key: 'ArrowDown', isDisabled })
      ).toBe(3);
      expect(
        resolveNextActiveOptionIndex({ currentIndex: 3, count: 5, key: 'ArrowDown', isDisabled })
      ).toBe(1);
      expect(
        resolveNextActiveOptionIndex({ currentIndex: 1, count: 5, key: 'ArrowUp', isDisabled })
      ).toBe(3);
      expect(
        resolveNextActiveOptionIndex({ currentIndex: 3, count: 5, key: 'ArrowUp', isDisabled })
      ).toBe(1);
      expect(
        resolveNextActiveOptionIndex({ currentIndex: 3, count: 5, key: 'Home', isDisabled })
      ).toBe(1);
      expect(
        resolveNextActiveOptionIndex({ currentIndex: 1, count: 5, key: 'End', isDisabled })
      ).toBe(3);
    });
  });

  describe('UI Design System & Primitive Contracts', () => {
    it('contains zero font-extrabold or font-black occurrences in src/components/ui/*.tsx', () => {
      const uiDir = path.join(process.cwd(), 'src', 'components', 'ui');
      const files = fs.readdirSync(uiDir).filter((f) => f.endsWith('.tsx'));
      expect(files.length).toBeGreaterThan(0);

      const violations: string[] = [];
      for (const file of files) {
        const content = fs.readFileSync(path.join(uiDir, file), 'utf8');
        if (/\bfont-(extrabold|black)\b/.test(content)) {
          violations.push(file);
        }
      }
      expect(violations).toEqual([]);
    });

    it('isolates Enter, Tab, and capture-phase Escape on Select and PhoneInput comboboxes', () => {
      for (const fileName of ['Select.tsx', 'PhoneInput.tsx']) {
        const source = fs.readFileSync(
          path.join(process.cwd(), 'src', 'components', 'ui', fileName),
          'utf8'
        );
        expect(source).toContain('tabIndex={-1}');
        expect(source).toContain("addEventListener('keydown', handleDocumentKeyDown, true)");
        expect(source).toContain("removeEventListener('keydown', handleDocumentKeyDown, true)");
        expect(source).toMatch(
          /if\s*\((?:event|e)\.key\s*===\s*'Enter'\)\s*\{\s*(?:event|e)\.preventDefault\(\);/
        );
        expect(source).toMatch(
          /if\s*\((?:event|e)\.key\s*===\s*'Escape'\)\s*\{\s*(?:event|e)\.preventDefault\(\);\s*(?:event|e)\.stopPropagation\(\);/
        );
        // Only trigger button + popover wrapper should attach onKeyDown (not the nested search input)
        expect(source.match(/\bonKeyDown=/g)?.length).toBe(2);
      }
    });
  });

  describe('acceptTreatmentPlanMutationSchema signerFullName validation', () => {
    it('preserves and trims signerFullName when valid', () => {
      const parsed = acceptTreatmentPlanMutationSchema.safeParse({
        action: 'ACCEPT_TREATMENT_PLAN',
        informedConsentAccepted: true,
        signerFullName: '  Ranya Al-Mansoor  ',
      });

      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.signerFullName).toBe('Ranya Al-Mansoor');
      }
    });

    it('rejects a 1-character signerFullName', () => {
      const parsed = acceptTreatmentPlanMutationSchema.safeParse({
        action: 'ACCEPT_TREATMENT_PLAN',
        informedConsentAccepted: true,
        signerFullName: 'R',
      });

      expect(parsed.success).toBe(false);
    });

    it('remains backwards-compatible when signerFullName is omitted', () => {
      const parsed = acceptTreatmentPlanMutationSchema.safeParse({
        action: 'ACCEPT_TREATMENT_PLAN',
        informedConsentAccepted: true,
      });

      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.signerFullName).toBeUndefined();
      }
    });
  });
});

