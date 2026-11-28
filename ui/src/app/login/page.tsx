import type {Metadata} from 'next';
import {LoginScreen} from '@/components/login-screen';

export const metadata: Metadata = {
  title: '登录 · DeepTest',
};

export default function LoginPage(): React.JSX.Element {
  return <LoginScreen />;
}
