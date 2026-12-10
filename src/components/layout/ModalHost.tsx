import { AdminAuthModal } from '../../features/admin/AdminAuthModal';
import { AuditLogModal } from '../../features/admin/AuditLogModal';
import { GlobalRoomsModal } from '../../features/admin/GlobalRoomsModal';
import { useMatchStore } from '../../store/useMatchStore';
import { BulkImportModal } from '../modals/BulkImportModal';
import { ConfirmModal } from '../modals/ConfirmModal';
import { MapPoolModal } from '../modals/MapPoolModal';
import { PlayerModal } from '../modals/PlayerModal';

export function ModalHost() {
  const modal = useMatchStore((s) => s.modal);
  const closeModal = useMatchStore((s) => s.closeModal);

  if (!modal) return null;

  if (modal.kind === 'confirm') {
    return (
      <ConfirmModal
        title={modal.title}
        message={modal.message}
        confirmLabel={modal.confirmLabel}
        danger={modal.danger}
        onConfirm={modal.onConfirm}
        onClose={closeModal}
      />
    );
  }

  if (modal.kind === 'player') {
    return <PlayerModal player={modal.player} onClose={closeModal} />;
  }

  if (modal.kind === 'bulkImport') {
    return <BulkImportModal onClose={closeModal} />;
  }

  if (modal.kind === 'mapPool') {
    return <MapPoolModal onClose={closeModal} />;
  }

  if (modal.kind === 'adminAuth') {
    return <AdminAuthModal onClose={closeModal} />;
  }

  if (modal.kind === 'auditLog') {
    return <AuditLogModal onClose={closeModal} />;
  }

  if (modal.kind === 'globalRooms') {
    return <GlobalRoomsModal onClose={closeModal} />;
  }

  return null;
}
