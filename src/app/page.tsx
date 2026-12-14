// Página raíz del proveedor. Cada club tiene su propio enlace: /<club>.
export default function Home() {
  return (
    <main className="mx-auto max-w-md p-8">
      <h1 className="text-2xl font-extrabold">Reservas de pádel</h1>
      <p className="mt-2 text-sm text-neutral-600">Abre el enlace que te compartió tu club para reservar.</p>
    </main>
  );
}
