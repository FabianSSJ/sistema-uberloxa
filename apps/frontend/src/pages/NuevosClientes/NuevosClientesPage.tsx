import { useMemo, useState } from 'react';
import { UserPlus, User, Car, Clock, CheckCircle2, Trash2, Inbox, Search, X } from 'lucide-react';
import { usePendientes, useDeleteCliente, useDeletePendientes } from '../../features/clientes/hooks/useClientes';
import { ClienteFormModal } from '../Clientes/ClienteFormModal';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { rankBy, scorePendiente } from '../../core/search/matchers';

/**
 * Bandeja de "Nuevos clientes": clientes agregados en caliente SIN código.
 * Acá se completan (se les asigna código y lo que falte) reutilizando el ClienteFormModal.
 */
export const NuevosClientesPage = () => {
  const { data: pendientes = [], isLoading } = usePendientes();
  const deleteMutation = useDeleteCliente();
  const deletePendientesMutation = useDeletePendientes();
  const [completarId, setCompletarId] = useState<number | null>(null);
  const [descartarData, setDescartarData] = useState<{ id: number; nombre: string } | null>(null);
  const [descartarTodosConfirm, setDescartarTodosConfirm] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // La bandeja llega completa desde el servidor, así que se filtra en el navegador.
  const filteredPendientes = useMemo(
    () => rankBy<any>(pendientes, searchQuery.trim(), scorePendiente),
    [pendientes, searchQuery],
  );

  const handleDescartar = (id: number, nombre: string) => {
    setDescartarData({ id, nombre });
  };

  return (
    <div className="animate-[fadeIn_0.5s_ease-in]">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
        <div className="flex items-center gap-3">
          <UserPlus className="text-blue-600" size={32} />
          <h2 className="text-2xl md:text-[1.75rem] text-gray-800 m-0 font-bold">Nuevos Clientes</h2>
          {pendientes.length > 0 && (
            <span className="px-2.5 py-1 text-sm font-bold bg-red-100 text-red-700 rounded-full">{pendientes.length} pendientes</span>
          )}
        </div>
        {pendientes.length > 0 && (
          <Button
            variant="danger"
            onClick={() => setDescartarTodosConfirm(true)}
            icon={<Trash2 size={16} />}
            isLoading={deletePendientesMutation.isPending}
          >
            Eliminar todos
          </Button>
        )}
      </div>
      <p className="text-gray-500 mb-6">Clientes agregados sin código. Completalos asignándoles un código (y lo que falte).</p>

      <div className="mb-6 relative">
        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
          <Search className="text-gray-400" size={20} />
        </div>
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Buscar por nombre, teléfono, dirección, sector, Charlie, unidad, chofer..."
          className="w-full pl-10 pr-10 py-3 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-sm"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-400 hover:text-gray-600 transition-colors"
            title="Limpiar búsqueda"
          >
            <X size={18} />
          </button>
        )}
      </div>

      {isLoading ? (
        <div className="flex justify-center py-20">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600" />
        </div>
      ) : pendientes.length === 0 ? (
        <div className="text-center py-[60px] px-5 text-gray-500 bg-white rounded-lg border border-gray-200 border-dashed">
          <Inbox size={64} className="mx-auto mb-5 opacity-40 text-blue-400" />
          <h3 className="text-xl font-medium text-gray-700 mb-2">Bandeja al día 🎉</h3>
          <p className="text-[0.9375rem] max-w-md mx-auto">No hay clientes pendientes de completar. Cuando agregues uno sin código, va a aparecer acá.</p>
        </div>
      ) : filteredPendientes.length === 0 ? (
        <div className="text-center py-[60px] px-5 text-gray-500 bg-white rounded-lg border border-gray-200 border-dashed">
          <Search size={64} className="mx-auto mb-5 opacity-30 text-gray-500" />
          <p className="text-[1.125rem] font-medium text-gray-700">No se encontraron resultados para "{searchQuery}".</p>
          <p className="text-sm text-gray-400 mt-1">Intenta con otro nombre, teléfono, dirección, Charlie o unidad.</p>
        </div>
      ) : (
        <div className="grid gap-4 grid-cols-[repeat(auto-fill,minmax(260px,1fr))]">
          {filteredPendientes.map((c: any) => (
            <div key={c.id} className="bg-white rounded-xl p-5 border border-gray-200 border-l-4 border-l-amber-400 shadow-sm hover:shadow-md transition-all flex flex-col justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <span className="px-2 py-0.5 text-[0.625rem] font-bold bg-amber-100 text-amber-700 rounded uppercase tracking-wide">Sin código</span>
                </div>
                <h3 className="text-[0.9375rem] font-bold text-gray-800 m-0 truncate">{c.nombre || 'Sin nombre'}</h3>
                {(() => {
                  const carrera = c.carreras?.[0];
                  const fecha = carrera?.createdAt ? new Date(carrera.createdAt) : null;
                  return (
                    <div className="mt-2 space-y-1">
                      <p className="text-[0.75rem] text-gray-500 flex items-center gap-1.5 m-0">
                        <User size={13} className="shrink-0" />
                        <span className="truncate">
                          Charlie: {carrera?.creadoPor?.nombre || <span className="italic text-gray-400">Sin registro</span>}
                        </span>
                      </p>
                      <p className="text-[0.75rem] text-gray-500 flex items-center gap-1.5 m-0">
                        <Car size={13} className="shrink-0" />
                        <span className="truncate">
                          {carrera?.unidad
                            ? `Unidad Nº ${carrera.unidad.numeroUnidad || 'S/N'}${carrera.unidad.choferNombre ? ` · ${carrera.unidad.choferNombre}` : ''}`
                            : <span className="italic text-gray-400">Sin unidad asignada</span>}
                        </span>
                      </p>
                      <p className="text-[0.75rem] text-gray-500 flex items-center gap-1.5 m-0">
                        <Clock size={13} className="shrink-0" />
                        {fecha
                          ? `${fecha.toLocaleDateString('es-EC')} · ${fecha.toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' })}`
                          : <span className="italic text-gray-400">Sin fecha</span>}
                      </p>
                    </div>
                  );
                })()}
              </div>
              <div className="flex gap-2 pt-2 border-t border-gray-100">
                <Button onClick={() => setCompletarId(c.id)} icon={<CheckCircle2 size={16} />} fullWidth>
                  Completar
                </Button>
                <button
                  onClick={() => handleDescartar(c.id, c.nombre)}
                  className="p-2 text-red-600 bg-red-50 hover:bg-red-100 rounded-md transition-colors shrink-0"
                  title="Descartar"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {completarId !== null && (
        <ClienteFormModal
          isOpen={completarId !== null}
          onClose={() => setCompletarId(null)}
          clienteId={completarId}
        />
      )}

      {descartarData && (
        <ConfirmDialog
          isOpen={true}
          onClose={() => setDescartarData(null)}
          onConfirm={() => {
            deleteMutation.mutate(descartarData.id);
            setDescartarData(null);
          }}
          title="Descartar cliente"
          message={
            <span>
              ¿Descartar a <span className="font-bold">"{descartarData.nombre}"</span>? Se eliminará de la bandeja.
            </span>
          }
          confirmText="Descartar"
          variant="danger"
        />
      )}

      {descartarTodosConfirm && (
        <ConfirmDialog
          isOpen={true}
          onClose={() => setDescartarTodosConfirm(false)}
          onConfirm={() => {
            deletePendientesMutation.mutate(undefined, {
              onSuccess: () => setDescartarTodosConfirm(false),
            });
          }}
          title="Eliminar todos los clientes pendientes"
          message={
            <span>
              ¿Estás seguro de eliminar los <span className="font-bold">{pendientes.length} clientes pendientes</span>? Se descartarán todos los registros de esta bandeja.
            </span>
          }
          confirmText="Sí, eliminar todos"
          variant="danger"
        />
      )}
    </div>
  );
};
