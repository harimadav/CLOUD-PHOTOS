import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { supabase } from '../services/supabaseClient';
import { BrandLogo } from '../components/BrandLogo';
import { MaterialSymbolsIcon } from '../components/MaterialSymbolsIcon';

export function ConfirmEmailPage() {
  const location = useLocation();
  const email = location.state?.email || '';
  const searchParams = new URLSearchParams(location.search);
  const hashParams = new URLSearchParams(location.hash.replace(/^#/, ''));
  const urlError =
    searchParams.get('error_description') ||
    hashParams.get('error_description') ||
    searchParams.get('error') ||
    hashParams.get('error');

  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState('');

  async function handleResend() {
    if (!email) return;
    setResending(true);
    setResendMessage('');
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email,
      });
      if (error) {
        setResendMessage(error.message || 'Could not resend confirmation email.');
      } else {
        setResendMessage('Confirmation email sent. Please check your inbox.');
      }
    } catch {
      setResendMessage('Network error while resending email.');
    } finally {
      setResending(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#121319] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md bg-white dark:bg-[#1E1F26] rounded-2xl shadow-sm border border-[#E8EAED] dark:border-[#2C2E38] p-8 sm:p-10 text-center space-y-5">
        <div className="flex justify-center">
          <BrandLogo size="md" />
        </div>

        <div className="mx-auto h-12 w-12 rounded-full bg-[#EEF0FF] dark:bg-[#253B73] text-[#4268C5] dark:text-[#B3C5FF] flex items-center justify-center">
          <MaterialSymbolsIcon name={urlError ? 'error' : 'mark_email_unread'} size={24} />
        </div>

        {urlError ? (
          <>
            <h1 className="text-xl font-bold text-[#202124] dark:text-[#E2E2EA]">Confirmation link invalid or expired</h1>
            <p className="text-sm text-[#8C1D1A] dark:text-[#F5B8B5] bg-[#FDECEC] dark:bg-[#3A1B1E] rounded-xl p-3">{urlError}</p>
          </>
        ) : (
          <>
            <h1 className="text-xl font-bold text-[#202124] dark:text-[#E2E2EA]">Check your email</h1>
            <p className="text-sm text-[#5F6368] dark:text-[#A1A3B2] leading-relaxed">
              We&apos;ve sent a confirmation link{email ? ` to ${email}` : ''}. Click the link in
              your inbox to activate your CLOUD PHOTOS account.
            </p>
          </>
        )}

        {resendMessage && (
          <p className="text-xs font-medium text-[#4268C5]">{resendMessage}</p>
        )}

        <div className="space-y-3 pt-2">
          {email && (
            <button
              type="button"
              onClick={handleResend}
              disabled={resending}
              className="w-full rounded-xl border border-[#E8EAED] bg-[#FAFAFC] hover:bg-[#F1F3F6] text-[#202124] font-medium py-2.5 px-4 text-sm transition duration-120 cursor-pointer"
            >
              {resending ? 'Resending...' : 'Resend confirmation email'}
            </button>
          )}

          <Link
            to="/login"
            className="block w-full rounded-xl bg-[#4268C5] hover:bg-[#3557AB] text-white font-semibold py-2.5 px-4 text-sm transition duration-120"
          >
            Return to Sign In
          </Link>
        </div>
      </div>
    </div>
  );
}
