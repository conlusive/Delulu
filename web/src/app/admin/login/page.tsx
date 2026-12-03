import { LoginForm } from "@/components/admin/LoginForm";

export default function LoginPage() {
  return (
    <div className="shell flex max-w-md flex-col gap-8 py-16 sm:py-24">
      <h1 className="text-3xl">Вхід в адмінку</h1>
      <LoginForm />
    </div>
  );
}
