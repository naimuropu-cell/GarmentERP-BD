import { FormEvent, useState } from 'react';
import { ArrowRight, Building2, Globe2 } from 'lucide-react';
import { WorkButton } from '../../components/common/Workspace';
import { useLanguage } from '../../context/LanguageContext';
import { api, DEMO_PROFILES } from '../../services/api';
import { User } from '../../types';

const demoRoles = ['SUPER_ADMIN', 'FACTORY_ADMIN', 'MERCHANDISER', 'QA_MANAGER', 'PROD_SUPERVISOR', 'STORE_OFFICER'] as const;

export function LoginView({ onLoginSuccess }: { onLoginSuccess: (user: User) => void }) {
  const { language, toggleLanguage, t } = useLanguage();
  const label = (en: string, bn: string) => language === 'bn' ? bn : en;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoading(true);
    setError(false);
    try {
      const response = await api.login(email.trim(), password);
      if (response.success && response.data) onLoginSuccess(response.data.user);
      else setError(true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--work-background)] px-4 py-8 text-slate-900">
      <div className="work-panel grid w-full max-w-4xl overflow-hidden md:grid-cols-[1fr_1.15fr]">
        <div className="relative overflow-hidden bg-[#073c31] p-5 text-white sm:p-8 md:p-9">
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-40 -end-28 size-[26rem] rounded-full border border-white/25" />
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-36 -end-24 size-[21rem] rounded-full border border-white/15" />
          <div className="relative flex items-center gap-3">
            <span className="rounded-lg border border-white/25 bg-white/10 p-2.5"><Building2 aria-hidden="true" className="size-5" /></span>
            <span className="text-lg font-extrabold">GarmentERP BD</span>
          </div>
          {import.meta.env.DEV && <section className="relative mt-5 border-t border-white/20 pt-4 md:mt-9">
            <h2 className="text-sm font-bold">{label('Demo accounts', 'ডেমো অ্যাকাউন্ট')}</h2>
            <p className="mt-1 text-xs leading-relaxed text-emerald-100">{label('Choose a role to fill the sign-in form with demo credentials.', 'ডেমো তথ্য দিয়ে সাইন-ইন ফর্ম পূরণ করতে ভূমিকা নির্বাচন করুন।')}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {demoRoles.map(role => {
                const profile = DEMO_PROFILES[role];
                return <WorkButton key={role} disabled={loading} aria-pressed={email.toLowerCase() === profile.email.toLowerCase()}
                  onClick={() => { setEmail(profile.email); setPassword(profile.pass); setError(false); }}>
                  {t(`role_${role}`, profile.title)}
                </WorkButton>;
              })}
            </div>
          </section>}
        </div>

        <div className="p-5 sm:p-8 md:p-9">
          <div className="flex items-start justify-between gap-3">
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{label('Sign in', 'সাইন ইন')}</h1>
            <WorkButton variant="quiet" title={label('Switch to Bangla', 'Switch to English')} onClick={toggleLanguage}>
              <Globe2 aria-hidden="true" />{label('বাংলা', 'English')}
            </WorkButton>
          </div>
          <form className="mt-5 grid gap-4" onSubmit={submit}>
            <label className="text-sm font-semibold">{label('Work email', 'অফিসের ইমেইল')}
              <input className="work-input mt-1" name="email" type="email" autoComplete="username" value={email} required
                onChange={event => setEmail(event.target.value)} />
            </label>
            <label className="text-sm font-semibold">{label('Password', 'পাসওয়ার্ড')}
              <input className="work-input mt-1" name="password" type="password" autoComplete="current-password" value={password} required
                onChange={event => setPassword(event.target.value)} />
            </label>
            {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
              {label('Could not sign in. Check your credentials and connection.', 'সাইন ইন করা যায়নি। আপনার তথ্য ও সংযোগ যাচাই করুন।')}
            </p>}
            <WorkButton type="submit" variant="primary" disabled={loading} className="mt-1 w-full">
              {loading ? label('Signing in…', 'সাইন ইন হচ্ছে…') : <>{label('Enter Workstation', 'ওয়ার্কস্টেশনে প্রবেশ করুন')}<ArrowRight aria-hidden="true" /></>}
            </WorkButton>
          </form>
        </div>
      </div>
    </main>
  );
}
