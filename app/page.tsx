'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Boxes, LogIn, UserPlus, Mail, Lock, User, AlertCircle } from 'lucide-react';
import { AppearanceMenu } from '@/components/appearance-provider';
import { useApp } from '@/lib/app-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';

export default function LoginPage() {
  const router = useRouter();
  const { signIn, signUp, session, loading } = useApp();
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!loading && session) router.replace('/dashboard');
  }, [session, loading, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        const { error: err } = await signIn(email.trim(), password);
        if (err) {
          setError(err === 'Invalid login credentials'
            ? 'Invalid email or password. Try the demo accounts below.'
            : err);
          setSubmitting(false);
          return;
        }
        router.push('/dashboard');
      } else {
        if (!fullName.trim()) {
          setError('Please enter your name');
          setSubmitting(false);
          return;
        }
        const { error: err } = await signUp(email.trim(), password, fullName.trim());
        if (err) {
          setError(err);
          setSubmitting(false);
          return;
        }
        router.push('/dashboard');
      }
    } catch (err: any) {
      setError(err.message);
      setSubmitting(false);
    }
  };

  const fillDemo = (demoEmail: string, demoPass: string) => {
    setEmail(demoEmail);
    setPassword(demoPass);
    setMode('login');
    setError(null);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="absolute right-4 top-4"><AppearanceMenu /></div>
      <div className="w-full max-w-5xl overflow-hidden rounded-md border bg-card shadow-xl lg:grid lg:grid-cols-2">
        {/* Left — branding */}
        <div className="relative hidden flex-col justify-between bg-sidebar p-10 text-white lg:flex">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sidebar-primary">
              <Boxes className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-lg font-semibold">ECommerce</h1>
              <p className="text-sm text-sidebar-foreground/60">Enterprise Operations Suite</p>
            </div>
          </div>
          <div className="space-y-4">
            <h2 className="text-2xl font-semibold leading-tight">
              Master data, platform content &amp; image management — unified.
            </h2>
            <p className="text-sm text-sidebar-foreground/70 leading-relaxed">
              Your role and company access are managed by the admin. Sign in with your
              credentials and the system shows you exactly what you need.
            </p>
            
          </div>
          <p className="text-xs text-sidebar-foreground/40">
             SKU · CMS · Images · Multi-Company
          </p>
        </div>

        {/* Right — form */}
        <div className="p-6 sm:p-10">
          <div className="mb-8">
            <h2 className="text-2xl font-bold tracking-tight">
              {mode === 'login' ? 'Sign in' : 'Create account'}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {mode === 'login'
                ? 'Enter your credentials to access your workspace.'
                : 'New users are assigned to a company by an admin after signup.'}
            </p>
          </div>

          {error && (
            <Alert variant="destructive" className="mb-4">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'signup' && (
              <div className="space-y-2">
                <Label htmlFor="name">Full Name</Label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Your name"
                    className="pl-9"
                    required
                  />
                </div>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  className="pl-9"
                  required
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="pl-9"
                  required
                  minLength={3}
                />
              </div>
            </div>

            <Button type="submit" className="w-full" size="lg" disabled={submitting}>
              {submitting ? (
                'Please wait…'
              ) : mode === 'login' ? (
                <>
                  <LogIn className="mr-2 h-4 w-4" />
                  Sign In
                </>
              ) : (
                <>
                  <UserPlus className="mr-2 h-4 w-4" />
                  Create Account
                </>
              )}
            </Button>
          </form>

          <div className="mt-6 text-center text-sm text-muted-foreground">
            {mode === 'login' ? (
              <>
                {' '}

              </>
            ) : (
              <>
                Already have an account?{' '}
                <button
                  onClick={() => { setMode('login'); setError(null); }}
                  className="font-medium text-primary hover:underline"
                >
                  Sign in
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
