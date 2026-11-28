'use client';
import {Archive, FolderPlus, LoaderCircle} from 'lucide-react';
import {useEffect, useState} from 'react';
import {ApiError, createProject, describeApiError, updateProject, type ProjectView} from '@/lib/api';
import {
  EMPTY_PROJECT_DRAFT,
  hasProjectDraftErrors,
  normalizeProjectDraft,
  validateProjectDraft,
  type ProjectDraft,
  type ProjectDraftErrors,
} from '@/lib/projects';
import {cn} from '@/lib/utils';
import {Button} from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import {ErrorText, RequiredMark} from './ui/primitives';

const INPUT_CLASS =
  'h-9 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none transition-shadow placeholder:text-muted-foreground/65 focus:border-[var(--primary-border)] focus:ring-2 focus:ring-[var(--primary-ring)] disabled:cursor-not-allowed disabled:opacity-60';

function FieldError({children}: {children?: string}): React.JSX.Element | null {
  if (!children) return null;
  return <span className="text-[11px] leading-4 text-red-600 dark:text-red-400">{children}</span>;
}

export function ProjectFormDialog({
  open,
  project,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  project: ProjectView | null;
  onOpenChange: (open: boolean) => void;
  onSaved: (project: ProjectView, mode: 'create' | 'edit') => void;
}): React.JSX.Element {
  const [draft, setDraft] = useState<ProjectDraft>(EMPTY_PROJECT_DRAFT);
  const [errors, setErrors] = useState<ProjectDraftErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDraft(
      project
        ? {
            code: project.code,
            name: project.name,
            description: project.description ?? '',
            status: project.status,
          }
        : {...EMPTY_PROJECT_DRAFT}
    );
    setErrors({});
    setError(null);
    setSaving(false);
    // The id is the stable identity; a refreshed project object should not wipe edits mid-form.
  }, [open, project?.id]);

  const update = <K extends keyof ProjectDraft>(key: K, value: ProjectDraft[K]): void => {
    setDraft((current) => ({...current, [key]: value}));
    setErrors((current) => ({...current, [key]: undefined}));
    setError(null);
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (saving) return;
    const normalized = normalizeProjectDraft(draft);
    const validation = validateProjectDraft(normalized);
    if (hasProjectDraftErrors(validation)) {
      setErrors(validation);
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const input = {
        code: normalized.code,
        name: normalized.name,
        description: normalized.description,
        status: normalized.status,
      };
      const saved = project ? await updateProject(project.id, input) : await createProject(input);
      onOpenChange(false);
      onSaved(saved, project ? 'edit' : 'create');
    } catch (caught) {
      const detail = describeApiError(caught);
      if (caught instanceof ApiError && caught.code === 'conflict' && detail.message.includes('编码')) {
        setErrors((current) => ({...current, code: detail.message}));
      } else {
        setError(detail.message);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!saving) onOpenChange(next);
      }}
    >
      <DialogContent className="w-[min(calc(100vw-2rem),46rem)] max-h-[92vh] overflow-y-auto p-5 sm:p-6">
        <DialogHeader>
          <DialogTitle>{project ? '编辑项目' : '新建项目'}</DialogTitle>
          <DialogDescription>
            {project ? '调整项目基础信息与状态。项目编码修改后会立即影响后续引用。' : '创建一个新的项目空间，创建者会自动成为项目负责人。'}
          </DialogDescription>
        </DialogHeader>

        <form className="mt-5 grid gap-4" onSubmit={(event) => void submit(event)}>
          {error && <ErrorText compact={false}>{error}</ErrorText>}

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid content-start gap-1.5 text-xs font-medium">
              <span>
                项目名称
                <RequiredMark />
              </span>
              <input
                autoFocus
                value={draft.name}
                maxLength={120}
                disabled={saving}
                placeholder="例如：支付平台"
                className={INPUT_CLASS}
                onChange={(event) => update('name', event.target.value)}
              />
              <FieldError>{errors.name}</FieldError>
            </label>

            <label className="grid content-start gap-1.5 text-xs font-medium">
              <span>
                项目编码
                <RequiredMark />
              </span>
              <input
                value={draft.code}
                maxLength={50}
                disabled={saving}
                spellCheck={false}
                placeholder="例如：payment-platform"
                className={`${INPUT_CLASS} font-mono text-[13px]`}
                onChange={(event) => update('code', event.target.value)}
                onBlur={() => update('code', draft.code.trim().toLowerCase())}
              />
              <span className="text-[11px] font-normal leading-4 text-muted-foreground">
                小写字母、数字、下划线或短横线，2 到 50 个字符。
              </span>
              <FieldError>{errors.code}</FieldError>
            </label>
          </div>

          <label className="grid gap-1.5 text-xs font-medium">
            项目描述
            <textarea
              value={draft.description}
              rows={4}
              maxLength={2000}
              disabled={saving}
              placeholder="简要说明项目目标、业务范围或协作约定。"
              className="min-h-28 w-full resize-y rounded-lg border border-border bg-background px-3 py-2.5 text-sm leading-6 text-foreground outline-none transition-shadow placeholder:text-muted-foreground/65 focus:border-[var(--primary-border)] focus:ring-2 focus:ring-[var(--primary-ring)] disabled:cursor-not-allowed disabled:opacity-60"
              onChange={(event) => update('description', event.target.value)}
            />
            <span className="flex items-center justify-between text-[11px] font-normal leading-4 text-muted-foreground">
              <span>可选，最多 2000 个字符。</span>
              <span className="tabular-nums">{draft.description.length} / 2000</span>
            </span>
            <FieldError>{errors.description}</FieldError>
          </label>

          <div className="grid gap-1.5 text-xs font-medium">
            项目状态
            <div className="grid gap-2 sm:grid-cols-2">
              {([
                {value: 'active' as const, label: '活跃', hint: '可继续协作与维护', Icon: FolderPlus},
                {value: 'archived' as const, label: '已归档', hint: '保留记录，停止常规协作', Icon: Archive},
              ]).map(({value, label, hint, Icon}) => (
                <button
                  key={value}
                  type="button"
                  disabled={saving}
                  aria-pressed={draft.status === value}
                  onClick={() => update('status', value)}
                  className={cn(
                    'flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors disabled:opacity-60',
                    draft.status === value
                      ? 'border-[var(--primary-border)] bg-[var(--primary-soft)] text-[var(--primary-soft-foreground)]'
                      : 'border-border bg-background text-foreground hover:bg-muted'
                  )}
                >
                  <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span>
                    <span className="block text-xs font-semibold">{label}</span>
                    <span className="mt-0.5 block text-[11px] font-normal text-muted-foreground">{hint}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          <DialogFooter className="mt-2 border-t border-border pt-4">
            <Button variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button type="submit" variant="default" disabled={saving}>
              {saving && <LoaderCircle className="size-3.5 animate-spin" aria-hidden />}
              {saving ? '正在保存…' : project ? '保存修改' : '创建项目'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
