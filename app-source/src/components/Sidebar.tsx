import React from 'react';
import { Plus, Edit2, PanelLeft } from '../lib/icons';
import { useApp, isMenCategory } from '../context/AppContext';
import { CategoryIcon } from './CategoryIcon';
import { createPage, usePages } from '../lib/projectStore';
import { setFreePage, useFreePage } from '../lib/projectNav';
import { useArchive } from '../lib/archive';

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ collapsed, onToggleCollapse }) => {
  const { categories, displayCategories, tasks, selectedCategory, setSelectedCategory, openCategoryModal, viewMode } = useApp();
  const inProjects = viewMode === 'projects';
  const pages = usePages();
  const archive = useArchive();
  const [showArchived, setShowArchived] = React.useState(false);
  const freePages = pages.filter((p) => !p.categoryId && !archive.has(p.id));
  const archivedCats = categories.filter((c) => archive.has('cat:' + c.id));
  const archivedPages = pages.filter((p) => !p.categoryId && archive.has(p.id));
  const freeSel = useFreePage();

  const getTaskCount = (catId: string) => {
    if (catId === 'all') return tasks.filter((t) => !t.completed && !isMenCategory(t.categoryId)).length;
    return tasks.filter((t) => t.categoryId === catId && !t.completed && !isMenCategory(t.categoryId)).length;
  };
  const pick = (id: string) => {
    setSelectedCategory(id);
    if (inProjects) setFreePage(null);
  };
  const catActive = (id: string) => selectedCategory === id && !(inProjects && freeSel);

  const row = (opts: { key: string; active: boolean; onClick: () => void; icon: React.ReactNode; label: string; right?: React.ReactNode; accent?: string; onContext?: (e: React.MouseEvent) => void; title?: string }) => (
    <div
      key={opts.key}
      onClick={opts.onClick}
      onContextMenu={opts.onContext}
      title={collapsed ? opts.label : opts.title}
      className={`group w-full flex items-center h-8 rounded-[8px] text-[14px] transition cursor-pointer relative ${collapsed ? 'justify-center px-0' : 'justify-between px-2.5'} ${
        opts.active ? 'bg-[rgba(10,132,255,0.12)] text-[#0A84FF] font-medium' : 'text-[#1C1C1E] dark:text-[#F5F5F7] hover:bg-black/5 dark:hover:bg-white/5'
      }`}
    >
      {opts.accent && <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full" style={{ backgroundColor: opts.accent }} />}
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-[18px] h-[18px] flex items-center justify-center shrink-0">{opts.icon}</div>
        {!collapsed && <span className="truncate">{opts.label}</span>}
      </div>
      {!collapsed && opts.right}
    </div>
  );

  return (
    <aside
      className={`shrink-0 h-full rounded-[14px] apple-panel !bg-[#F2F2F7] dark:!bg-[#1F1F21] border border-[rgba(60,60,67,0.10)] dark:border-[rgba(255,255,255,0.08)] overflow-hidden flex flex-col transition-all duration-200 ease-in-out ${
        collapsed ? 'w-[56px]' : 'w-[220px]'
      }`}
    >
      <div className="flex-1 overflow-y-auto overflow-x-hidden space-y-1 p-2 pt-3">
        {row({
          key: 'all',
          active: catActive('all'),
          onClick: () => pick('all'),
          icon: <span className="w-4 text-[15px] leading-none text-center">🗂️</span>,
          label: inProjects ? 'All projects' : 'All',
          right: <span className={`text-xs ${catActive('all') ? 'text-[#0A84FF]' : 'text-[#8E8E93]'}`}>{inProjects ? '' : getTaskCount('all')}</span>,
        })}
        <div className="my-1.5 h-[1px] bg-[rgba(60,60,67,0.08)] dark:bg-[rgba(255,255,255,0.08)]" />

        {displayCategories.filter((c) => !archive.has('cat:' + c.id)).map((cat) => {
          const count = getTaskCount(cat.id);
          const active = catActive(cat.id);
          return row({
            key: cat.id,
            active,
            onClick: () => pick(cat.id),
            onContext: (e) => {
              e.preventDefault();
              openCategoryModal(cat);
            },
            title: `${cat.name} (${count}) · right-click to edit`,
            accent: cat.color,
            icon: (
              <span style={{ color: cat.color }}>
                <CategoryIcon name={cat.icon || cat.type || 'Folder'} size={16} />
              </span>
            ),
            label: cat.name,
            right: (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openCategoryModal(cat);
                  }}
                  title={`Edit ${cat.name}`}
                  className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 text-[#8E8E93] transition"
                >
                  <Edit2 className="w-3 h-3" />
                </button>
                <span className={`text-xs ${active ? 'text-[#0A84FF] font-medium' : 'text-[#8E8E93]'}`}>{count}</span>
              </div>
            ),
          });
        })}

        {inProjects && (
          <>
            <div className={`mt-3 mb-1 flex items-center ${collapsed ? 'justify-center' : 'px-2.5'}`}>
              {!collapsed && <span className="text-[11px] font-medium text-[#8E8E93]">Pages</span>}
              <button
                type="button"
                onClick={() => setFreePage(createPage('Untitled'))}
                aria-label="New page"
                title="New page"
                className={`p-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10 text-[#8E8E93] hover:text-[#1C1C1E] dark:hover:text-[#F5F5F7] cursor-pointer ${collapsed ? '' : 'ml-auto'}`}
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
            {freePages.map((p) =>
              row({
                key: p.id,
                active: freeSel === p.id,
                onClick: () => setFreePage(p.id),
                icon: <span className="text-[14px] leading-none">{p.icon || '📄'}</span>,
                label: p.title || 'Untitled',
              })
            )}
            {!collapsed && archivedCats.length + archivedPages.length > 0 && (
              <>
                <button type="button" onClick={() => setShowArchived((v) => !v)} className="mt-3 mb-1 px-2.5 text-[11px] font-medium text-[#8E8E93] hover:text-[var(--text-primary)] cursor-pointer">
                  {showArchived ? '▾' : '▸'} Archived {archivedCats.length + archivedPages.length}
                </button>
                {showArchived && (
                  <div className="opacity-60">
                    {archivedCats.map((c) =>
                      row({
                        key: 'a' + c.id,
                        active: catActive(c.id),
                        onClick: () => pick(c.id),
                        icon: <CategoryIcon name={c.icon || c.type || 'Folder'} size={16} />,
                        label: c.name,
                      })
                    )}
                    {archivedPages.map((p) =>
                      row({
                        key: 'a' + p.id,
                        active: freeSel === p.id,
                        onClick: () => setFreePage(p.id),
                        icon: <span className="text-[14px] leading-none">{p.icon || '📄'}</span>,
                        label: p.title || 'Untitled',
                      })
                    )}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>

      <div className={`p-2 border-t border-[rgba(60,60,67,0.08)] dark:border-[rgba(255,255,255,0.08)] shrink-0 flex items-center gap-1 ${collapsed ? 'flex-col' : ''}`}>
        <button
          onClick={() => openCategoryModal()}
          title="Add New Category"
          className={`flex items-center h-8 rounded-[8px] text-xs font-medium text-[#0A84FF] hover:bg-black/5 dark:hover:bg-white/5 transition cursor-pointer outline-none gap-2 ${collapsed ? 'w-8 justify-center' : 'flex-1 justify-start px-2.5'}`}
        >
          <Plus className="w-4 h-4 shrink-0" />
          {!collapsed && <span>New Category</span>}
        </button>
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="tab-btn shrink-0 w-8 h-8 flex items-center justify-center rounded-[8px] text-[#8E8E93] hover:text-[var(--text-primary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer"
        >
          <PanelLeft className="w-[18px] h-[18px]" strokeWidth={1.75} />
        </button>
      </div>
    </aside>
  );
};
