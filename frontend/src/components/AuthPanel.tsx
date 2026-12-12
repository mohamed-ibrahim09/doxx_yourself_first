import { Authenticator, ThemeProvider, createTheme } from '@aws-amplify/ui-react';
import { LogoMark } from './Logo';

const theme = createTheme({
  name: 'dyf-console',
  tokens: {
    colors: {
      background: { primary: { value: '#0A0E13' }, secondary: { value: '#0E141B' } },
      font: {
        primary: { value: '#D9E3EA' }, secondary: { value: '#93A4B3' }, tertiary: { value: '#93A4B3' },
        interactive: { value: '#39FF88' }, error: { value: '#FF5A6A' },
      },
      border: { primary: { value: '#22303C' }, secondary: { value: '#22303C' }, focus: { value: '#39FF88' } },
      primary: {
        10: { value: '#0d2a1b' }, 20: { value: '#11402a' }, 40: { value: '#1d8a52' }, 60: { value: '#2fd273' },
        80: { value: '#39FF88' }, 90: { value: '#7dffb1' }, 100: { value: '#b9ffd5' },
      },
    },
    fonts: {
      default: { variable: { value: "'Chakra Petch', system-ui, sans-serif" }, static: { value: "'Chakra Petch', system-ui, sans-serif" } },
    },
    radii: { small: { value: '2px' }, medium: { value: '3px' }, large: { value: '4px' } },
    components: {
      authenticator: {
        router: { borderWidth: { value: '0' }, backgroundColor: { value: 'transparent' }, boxShadow: { value: 'none' } },
      },
      button: {
        primary: {
          backgroundColor: { value: '#39FF88' }, color: { value: '#03140A' },
          _hover: { backgroundColor: { value: '#7dffb1' }, color: { value: '#03140A' } },
          _focus: { backgroundColor: { value: '#7dffb1' }, color: { value: '#03140A' } },
          _active: { backgroundColor: { value: '#2fd273' }, color: { value: '#03140A' } },
        },
        link: { color: { value: '#39FF88' }, _hover: { color: { value: '#7dffb1' }, backgroundColor: { value: 'transparent' } } },
      },
      fieldcontrol: {
        color: { value: '#E6EEF3' },
        borderColor: { value: '#2A3A48' },
        _focus: { borderColor: { value: '#39FF88' }, boxShadow: { value: '0 0 0 1px #39FF88' } },
      },
      tabs: {
        borderColor: { value: '#22303C' },
        item: {
          color: { value: '#93A4B3' }, borderColor: { value: '#22303C' },
          _hover: { color: { value: '#D9E3EA' } },
          _active: { color: { value: '#39FF88' }, borderColor: { value: '#39FF88' }, backgroundColor: { value: 'transparent' } },
        },
      },
    },
  },
});

const components = {
  Header() {
    return (
      <div className="auth__head">
        <LogoMark size={40} />
        <div>
          <p className="auth__title">Analyst access</p>
          <p className="auth__sub">Your scans are private to your account. New here? Create one — we email a 6-digit code to verify it.</p>
        </div>
      </div>
    );
  },
  Footer() {
    return <p className="auth__foot">Amazon Cognito · email + password · tokens never leave this browser except as a Bearer header to /api.</p>;
  },
};

/** Themed Amplify Authenticator (sign-in, sign-up with email code, reset). */
export function AuthPanel() {
  return (
    <section className="auth">
      <ThemeProvider theme={theme} colorMode="dark">
        <Authenticator loginMechanisms={['email']} signUpAttributes={['email']} components={components} />
      </ThemeProvider>
    </section>
  );
}
