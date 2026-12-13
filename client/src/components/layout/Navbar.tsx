import { useEffect, useRef, useState } from 'react';
import {
  Bell, Building2, Check, ChevronDown, ChevronRight, Clock, Globe2, LogOut, MapPin, Search, X
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { MODULE_MENUS, SubMenuItem } from '../../navigation/navConfig';
import { DEMO_PROFILES } from '../../services/api';
import { SystemRoleCode, User } from '../../types';
import { WorkButton } from '../common/Workspace';

interface NavbarProps {
  user: User;
  currentTab: string;
  currentSubTab?: string;
  onSelectTab: (tabId: string, subTab?: string) => void;
  onLogout: () => void;
  onSwitchRole?: (roleCode: SystemRoleCode) => void;
  selectedFactory: string;
  onSelectFactory: (id: string) => void;
}

const demoRoles = ['SUPER_ADMIN', 'FACTORY_ADMIN', 'MERCHANDISER', 'QA_MANAGER', 'PROD_SUPERVISOR', 'STORE_OFFICER'] as const;
const pageKey = (page: SubMenuItem) => JSON.stringify([page.id, page.subTab ?? '']);

function DhakaClock({ language }: { language: 'en' | 'bn' }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const interval = window.setInterval(() => setNow(new Date()), 10000);
    return () => window.clearInterval(interval);
  }, []);
  const clock = new Intl.DateTimeFormat(language === 'bn' ? 'bn-BD' : 'en-GB', {
    timeZone: 'Asia/Dhaka', hour: '2-digit', minute: '2-digit'
  });
  return (
    <div className="hidden items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-slate-600 2xl:flex">
      <Clock aria-hidden="true" className="size-4 text-emerald-800" />
      <span>{language === 'bn' ? 'ঢাকা' : 'Dhaka'}</span>
      <time dateTime={now.toISOString()} className="tabular-nums">{clock.format(now)}</time>
    </div>
  );
}

export function Navbar({ user, currentTab, currentSubTab, onSelectTab, onLogout, onSwitchRole, selectedFactory, onSelectFactory }: NavbarProps) {
  const { language, toggleLanguage, t } = useLanguage();
  const copy = (en: string, bn: string) => language === 'bn' ? bn : en;
  const [open, setOpen] = useState<string>();
  const [query, setQuery] = useState('');
  const header = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const accountLabel = copy('Account menu', 'অ্যাকাউন্ট মেনু');
  const factoryLabel = copy('Factory', 'কারখানা');
  const screenLabel = copy('Screen', 'স্ক্রিন');
  const searchLabel = copy('Find a screen', 'স্ক্রিন খুঁজুন');

  const menus = MODULE_MENUS.map(menu => ({
    ...menu,
    items: menu.items.filter(item => !item.permission || user.role.code === 'SUPER_ADMIN' || user.role.permissions.includes(item.permission))
  })).filter(menu => menu.items.length);
  const pages = menus.flatMap(menu => menu.items.map(item => ({ item, menu })));
  const current = pages.find(({ item }) => item.id === currentTab && item.subTab === currentSubTab)
    ?? pages.find(({ item }) => item.id === currentTab);
  const pageTitle = (item: SubMenuItem) => {
    if (item.id === 'overview') return copy('Factory overview', 'কারখানার সারসংক্ষেপ');
    if (item.id === 'orders') return copy('Buyer orders', 'বায়ার অর্ডার');
    return t(`sub_${item.id.replace(/-/g, '_')}`, item.shortLabel);
  };
  const needle = query.trim().toLocaleLowerCase();
  const results = pages.filter(({ item, menu }) => !needle || [
    pageTitle(item), item.label, item.shortLabel, menu.title, t(`module_${menu.id}`, menu.shortTitle)
  ].some(value => value.toLocaleLowerCase().includes(needle)));

  const choose = (item: SubMenuItem) => {
    onSelectTab(item.id, item.subTab);
    setOpen(undefined);
  };

  const openSearch = () => {
    setOpen(undefined);
    if (dialog.current && !dialog.current.open) {
      dialog.current.showModal();
      searchInput.current?.focus();
    }
  };

  useEffect(() => {
    const handlePointer = (event: PointerEvent) => {
      if (!header.current?.contains(event.target as Node)) setOpen(undefined);
    };
    const handleKeys = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (dialog.current?.open) dialog.current.close();
        else openSearch();
      }
      if (event.key === 'Escape' && !dialog.current?.open && open) {
        setOpen(undefined);
        trigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown', handlePointer);
    document.addEventListener('keydown', handleKeys);
    return () => {
      document.removeEventListener('pointerdown', handlePointer);
      document.removeEventListener('keydown', handleKeys);
    };
  }, [open]);

  const toggle = (id: string, button: HTMLButtonElement) => {
    trigger.current = button;
    setOpen(value => value === id ? undefined : id);
  };

  const renderFactorySelect = (className: string, showCode = false) => (
    <select aria-label={factoryLabel} className={className} value={selectedFactory}
      onChange={event => { onSelectFactory(event.target.value); setOpen(undefined); }}>
      {!user.factories.length && <option value="">{copy('No factory assigned', 'কারখানা নেই')}</option>}
      {user.factories.map(factory => <option key={factory.id} value={factory.id}>
        {factory.name}{showCode ? ` (${factory.code})` : ''}
      </option>)}
    </select>
  );

  const alerts = pages.find(({ item }) => item.id === 'analytics' && item.subTab === 'alerts');
  const initials = user.fullName.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('');

  return (
    <header ref={header} className="sticky top-0 z-40 shrink-0 border-b border-[#dbe5e0] bg-white text-slate-900 shadow-sm">
      <div className="flex min-h-16 items-center justify-between gap-2 px-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <button type="button" aria-label={copy('Go to factory overview', 'কারখানার সারসংক্ষেপে যান')} onClick={() => {
            setOpen(undefined);
            onSelectTab('overview');
          }} className="group flex shrink-0 items-center gap-2 rounded-lg">
            <span aria-hidden="true" className="flex size-9 items-center justify-center rounded-lg bg-emerald-900 text-white">
              <Building2 className="size-[18px]" />
            </span>
            <span className="hidden text-sm font-extrabold tracking-tight group-hover:text-emerald-800 min-[350px]:inline sm:text-base">
              GarmentERP <span className="text-emerald-800">BD</span>
            </span>
          </button>
          <div className="hidden min-w-0 items-center gap-2 border-s border-[#e1e9e5] ps-3 lg:flex">
            <MapPin aria-hidden="true" className="size-4 shrink-0 text-emerald-800" />
            {renderFactorySelect('work-input max-w-[250px] truncate text-xs font-semibold', true)}
          </div>
        </div>

        <div className="mx-3 hidden w-full max-w-64 lg:block">
          <WorkButton onClick={openSearch} aria-label={searchLabel} aria-haspopup="dialog" className="nav-search-trigger">
            <span className="flex items-center gap-2"><Search aria-hidden="true" />{searchLabel}</span>
            <kbd className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-600">Ctrl K</kbd>
          </WorkButton>
        </div>

        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
          <DhakaClock language={language} />
          <div className="lg:hidden">
            <WorkButton variant="quiet" aria-label={searchLabel} aria-haspopup="dialog" onClick={openSearch} className="nav-icon-button">
              <Search aria-hidden="true" />
            </WorkButton>
          </div>
          <WorkButton variant="quiet" onClick={toggleLanguage} title={copy('Switch to Bangla', 'Switch to English')}
            className="min-w-10 px-2">
            <Globe2 aria-hidden="true" className="hidden sm:block" />{copy('বাংলা', 'EN')}
          </WorkButton>
          {alerts && <div className="hidden sm:block">
            <WorkButton variant="quiet" onClick={() => choose(alerts.item)} aria-label={copy('Plant alerts', 'কারখানার সতর্কতা')} className="nav-icon-button">
              <Bell aria-hidden="true" />
            </WorkButton>
          </div>}
          <div className="relative">
            <button type="button" id="nav-account-button" aria-label={accountLabel} aria-expanded={open === 'account'}
              aria-controls={open === 'account' ? 'nav-account-panel' : undefined}
              onClick={event => toggle('account', event.currentTarget)}
              className="flex min-h-10 items-center gap-1 rounded-lg px-1.5 hover:bg-emerald-50">
              <span className="grid size-8 place-items-center rounded-full bg-emerald-900 text-xs font-bold text-white">{initials}</span>
              <ChevronDown aria-hidden="true" className="size-3.5 text-slate-600" />
            </button>
            {open === 'account' && <section id="nav-account-panel" aria-labelledby="nav-account-button"
              className="work-panel absolute end-0 top-full z-50 mt-2 w-[min(17rem,calc(100vw-1.5rem))] p-3.5">
              <p className="break-words text-sm font-extrabold">{user.fullName}</p>
              <p className="mt-0.5 break-all text-xs text-slate-600">{user.email}</p>
              <p className="mt-2 text-xs font-semibold text-emerald-800">{t(`role_${user.role.code}`, user.role.name)}</p>
              {onSwitchRole && <label className="mt-3 block text-xs font-semibold">
                {copy('Demo role', 'ডেমো ভূমিকা')}
                <select className="work-input mt-1" value={user.role.code} onChange={event => {
                  onSwitchRole(event.target.value as SystemRoleCode);
                  setOpen(undefined);
                }}>
                  {!demoRoles.some(role => role === user.role.code) && <option value={user.role.code}>{user.role.name}</option>}
                  {demoRoles.map(role => <option key={role} value={role}>{t(`role_${role}`, DEMO_PROFILES[role].title)}</option>)}
                </select>
              </label>}
              <WorkButton variant="quiet" className="mt-2 w-full justify-start text-rose-800" onClick={onLogout}>
                <LogOut aria-hidden="true" />{copy('Sign out', 'সাইন আউট')}
              </WorkButton>
            </section>}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 border-t border-[#e6ede9] px-3 py-2 lg:hidden">
        <label className="min-w-0 text-[11px] font-semibold text-slate-600">{factoryLabel}
          {renderFactorySelect('work-input mt-1 truncate text-xs')}
        </label>
        <label className="min-w-0 text-[11px] font-semibold text-slate-600">{screenLabel}
          <select aria-label={screenLabel} className="work-input mt-1 truncate text-xs" value={current ? pageKey(current.item) : ''}
            onChange={event => {
              const page = pages.find(({ item }) => pageKey(item) === event.target.value);
              if (page) choose(page.item);
            }}>
            {!current && <option value="">{copy('Choose a screen', 'স্ক্রিন নির্বাচন করুন')}</option>}
            {menus.map(menu => <optgroup key={menu.id} label={t(`module_${menu.id}`, menu.shortTitle)}>
              {menu.items.map(item => <option key={pageKey(item)} value={pageKey(item)}>{pageTitle(item)}</option>)}
            </optgroup>)}
          </select>
        </label>
      </div>

      <div className="hidden min-w-0 items-center justify-between gap-3 border-t border-[#e6ede9] px-4 lg:flex">
        <nav aria-label={copy('Modules', 'মডিউল')} className="hidden flex-wrap items-center gap-0.5 xl:flex">
          {menus.map((menu, index) => {
            const active = current?.menu.id === menu.id;
            const expanded = open === menu.id;
            const direct = menu.items.length === 1;
            const panelId = `nav-module-${menu.id}`;
            const Icon = menu.icon;
            return <div key={menu.id} className="relative">
              <button type="button"
                className={`flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-xs font-bold ${active || expanded ? 'text-emerald-900' : 'text-slate-600 hover:text-slate-900'} ${expanded ? 'bg-emerald-50' : ''}`}
                aria-current={direct && active ? 'page' : undefined}
                aria-expanded={direct ? undefined : expanded}
                aria-controls={expanded ? panelId : undefined}
                onClick={event => direct ? choose(menu.items[0]) : toggle(menu.id, event.currentTarget)}>
                <Icon className="size-4 shrink-0" />
                {t(`module_${menu.id}`, menu.shortTitle)}
                {!direct && <ChevronDown aria-hidden="true" className="size-3 shrink-0" />}
              </button>
              {expanded && <div id={panelId}
                className={`work-panel absolute top-full z-50 mt-1 grid w-64 gap-1 p-1.5 shadow-lg ${index >= menus.length - 3 ? 'end-0' : 'start-0'}`}>
                {menu.items.map(item => {
                  const selected = item === current?.item;
                  const PageIcon = item.icon;
                  return <button key={pageKey(item)} type="button" onClick={() => choose(item)} aria-current={selected ? 'page' : undefined}
                    className={`flex min-h-10 items-center gap-2 rounded-md px-2 text-start text-sm font-semibold hover:bg-emerald-50 ${selected ? 'bg-emerald-50 text-emerald-900' : 'text-slate-700'}`}>
                    <PageIcon className="size-4 shrink-0" />
                    <span>{pageTitle(item)}</span>
                    {selected && <Check aria-hidden="true" className="ms-auto size-4 shrink-0" />}
                  </button>;
                })}
              </div>}
            </div>;
          })}
        </nav>
        {current && <nav aria-label={copy('Breadcrumb', 'বর্তমান অবস্থান')}
          className="flex min-h-9 min-w-0 items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-slate-600 xl:max-w-[27%]">
          <button type="button" className="shrink-0 rounded px-1 hover:text-emerald-800" onClick={() => onSelectTab('overview')}>
            {copy('Home', 'হোম')}
          </button>
          <ChevronRight aria-hidden="true" className="size-3 shrink-0" />
          {current.menu.id !== 'dashboard' && <>
            <button type="button" className="min-w-0 truncate rounded px-1 hover:text-emerald-800"
              onClick={() => choose(current.menu.items.find(item => item.id === current.menu.defaultTabId) ?? current.menu.items[0])}>
              {t(`module_${current.menu.id}`, current.menu.shortTitle)}
            </button>
            <ChevronRight aria-hidden="true" className="size-3 shrink-0" />
          </>}
          <span aria-current="page" className="min-w-0 truncate text-emerald-900" title={pageTitle(current.item)}>{pageTitle(current.item)}</span>
        </nav>}
      </div>

      <dialog ref={dialog} aria-label={searchLabel} onClose={() => setQuery('')}
        className="work-panel w-[min(36rem,calc(100%-2rem))] p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/40">
        <form onSubmit={event => {
          event.preventDefault();
          if (results[0]) {
            choose(results[0].item);
            dialog.current?.close();
          }
        }} className="flex items-center gap-2 border-b border-[#e6ede9] p-3">
          <Search aria-hidden="true" className="ms-1 size-5 shrink-0 text-emerald-800" />
          <input ref={searchInput} type="search" aria-label={searchLabel} placeholder={searchLabel} value={query}
            onChange={event => setQuery(event.target.value)} className="work-input" />
          <WorkButton variant="quiet" aria-label={copy('Close search', 'খোঁজ বন্ধ করুন')} onClick={() => dialog.current?.close()} className="nav-icon-button">
            <X aria-hidden="true" />
          </WorkButton>
        </form>
        <div className="max-h-[55vh] overflow-y-auto p-2">
          {results.length ? results.map(({ item, menu }) => {
            const Icon = item.icon;
            return <button key={pageKey(item)} type="button" onClick={() => { choose(item); dialog.current?.close(); }}
              className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start hover:bg-emerald-50 focus-visible:bg-emerald-50">
              <Icon className="size-4 shrink-0 text-emerald-800" />
              <span className="min-w-0 flex-1 text-sm font-bold">{pageTitle(item)}</span>
              <span className="hidden shrink-0 text-xs text-slate-600 sm:inline">{t(`module_${menu.id}`, menu.shortTitle)}</span>
            </button>;
          }) : <p role="status" className="p-5 text-center text-sm text-slate-600">{copy('No matching screens', 'মিল আছে এমন স্ক্রিন নেই')}</p>}
        </div>
      </dialog>
    </header>
  );
}
