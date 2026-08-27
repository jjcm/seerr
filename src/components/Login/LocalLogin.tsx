import Button from '@app/components/Common/Button';
import useSettings from '@app/hooks/useSettings';
import defineMessages from '@app/utils/defineMessages';
import { ArrowLeftOnRectangleIcon } from '@heroicons/react/24/outline';
import {
  ExclamationTriangleIcon,
  EyeIcon,
  EyeSlashIcon,
} from '@heroicons/react/24/solid';
import { MediaServerType } from '@server/constants/server';
import axios from 'axios';
import Link from 'next/link';
import type { FormEvent } from 'react';
import { useState } from 'react';
import { useIntl } from 'react-intl';

const messages = defineMessages('components.Login', {
  loginwithapp: 'Login with {appName}',
  username: 'Username',
  email: 'Email Address',
  password: 'Password',
  validationemailrequired: 'You must provide a valid email address',
  validationpasswordrequired: 'You must provide a password',
  jellyfinLocalLoginHint:
    "If you haven't set an email address in your profile, use your {mediaServerName} username instead.",
  loginerror: 'Something went wrong while trying to sign in.',
  credentialerror: 'The email address or password is incorrect.',
  tipEmailHasTrailingWhitespace: 'The email ends with whitespace',
  signingin: 'Signing In…',
  signin: 'Sign In',
  forgotpassword: 'Forgot Password?',
});

interface LocalLoginProps {
  revalidate: () => void;
}

const LocalLogin = ({ revalidate }: LocalLoginProps) => {
  const intl = useIntl();
  const settings = useSettings();
  const [loginError, setLoginError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [touched, setTouched] = useState({ email: false, password: false });
  const [isSubmitting, setSubmitting] = useState(false);
  const [isPasswordHidden, setPasswordHidden] = useState(true);

  const emailError =
    touched.email && !email
      ? intl.formatMessage(messages.validationemailrequired)
      : null;
  const passwordError =
    touched.password && !password
      ? intl.formatMessage(messages.validationpasswordrequired)
      : null;

  const passwordResetEnabled =
    settings.currentSettings.applicationUrl &&
    settings.currentSettings.emailEnabled;

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setTouched({ email: true, password: true });
    if (!email || !password || isSubmitting) {
      return;
    }
    setSubmitting(true);
    try {
      await axios.post('/api/v1/auth/local', { email, password });
    } catch (err) {
      setLoginError(
        intl.formatMessage(
          axios.isAxiosError(err) && err.response?.status === 403
            ? messages.credentialerror
            : messages.loginerror
        )
      );
    } finally {
      setSubmitting(false);
      revalidate();
    }
  };

  return (
    <form data-form-type="login" onSubmit={handleSubmit} noValidate>
      <div>
        <h2 className="-mt-1 mb-6 text-center text-lg font-bold text-neutral-200">
          {intl.formatMessage(messages.loginwithapp, {
            appName: settings.currentSettings.applicationTitle,
          })}
        </h2>

        <div className="mb-4 mt-1">
          <div className="form-input-field">
            <input
              id="email"
              name="email"
              placeholder={intl.formatMessage(messages.email)}
              type="text"
              inputMode="email"
              data-testid="email"
              data-form-type="username,email"
              className="!bg-gray-700/80 placeholder:text-gray-400"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onBlur={() => setTouched((t) => ({ ...t, email: true }))}
            />
          </div>
          {touched.email && email.match(/\s$/) && (
            <div className="warning label-tip flex items-center">
              <ExclamationTriangleIcon className="mr-1 h-4 w-4" />
              {intl.formatMessage(messages.tipEmailHasTrailingWhitespace)}
            </div>
          )}
          {emailError && <div className="error">{emailError}</div>}
          {(settings.currentSettings.mediaServerType ===
            MediaServerType.JELLYFIN ||
            settings.currentSettings.mediaServerType ===
              MediaServerType.EMBY) && (
            <div className="mt-1 text-xs text-gray-400">
              {intl.formatMessage(messages.jellyfinLocalLoginHint, {
                mediaServerName:
                  settings.currentSettings.mediaServerType ===
                  MediaServerType.JELLYFIN
                    ? 'Jellyfin'
                    : 'Emby',
              })}
            </div>
          )}
        </div>
        <div className="mb-2 mt-1">
          <div className="form-input-field">
            <input
              id="password"
              name="password"
              type={isPasswordHidden ? 'password' : 'text'}
              placeholder={intl.formatMessage(messages.password)}
              autoComplete="current-password"
              data-testid="password"
              data-form-type="password"
              className="rounded-l-only !bg-gray-700/80 placeholder:text-gray-400"
              data-1pignore="false"
              data-lpignore="false"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onBlur={() => setTouched((t) => ({ ...t, password: true }))}
            />
            <button
              onClick={(e) => {
                e.preventDefault();
                setPasswordHidden(!isPasswordHidden);
              }}
              type="button"
              className="input-action"
            >
              {isPasswordHidden ? <EyeSlashIcon /> : <EyeIcon />}
            </button>
          </div>
          <div className="flex">
            {passwordError && <div className="error">{passwordError}</div>}
            <div className="flex-grow" />
            {passwordResetEnabled && (
              <Link
                href="/resetpassword"
                className="pt-2 text-sm text-indigo-500 hover:text-indigo-400"
              >
                {intl.formatMessage(messages.forgotpassword)}
              </Link>
            )}
          </div>
        </div>
        {loginError && (
          <div className="mb-2 mt-1 sm:col-span-2 sm:mt-0">
            <div className="error">{loginError}</div>
          </div>
        )}
      </div>

      <Button
        buttonType="primary"
        type="submit"
        disabled={isSubmitting || !!emailError || !!passwordError}
        data-testid="local-signin-button"
        className="mt-2 w-full shadow-sm"
      >
        <ArrowLeftOnRectangleIcon />
        <span>
          {isSubmitting
            ? intl.formatMessage(messages.signingin)
            : intl.formatMessage(messages.signin)}
        </span>
      </Button>
    </form>
  );
};

export default LocalLogin;
