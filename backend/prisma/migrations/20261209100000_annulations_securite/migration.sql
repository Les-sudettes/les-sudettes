-- AlterEnum
ALTER TYPE "EventStatus" ADD VALUE 'CANCELLED';

-- AlterEnum
ALTER TYPE "ReservationStatus" ADD VALUE 'REFUND_PENDING';
ALTER TYPE "ReservationStatus" ADD VALUE 'REFUNDED';

-- AlterTable
ALTER TABLE "event" ADD COLUMN     "cancel_reason" TEXT,
ADD COLUMN     "min_participants" INTEGER NOT NULL DEFAULT 5;

-- AlterTable
ALTER TABLE "reservation" ADD COLUMN     "cancel_token" TEXT,
ADD COLUMN     "cancelled_at" TIMESTAMP(3),
ADD COLUMN     "refunded_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "session" (
    "id_session" SERIAL NOT NULL,
    "token_hash" TEXT NOT NULL,
    "id_user" INTEGER NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "session_pkey" PRIMARY KEY ("id_session")
);

-- CreateIndex
CREATE UNIQUE INDEX "session_token_hash_key" ON "session"("token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "reservation_cancel_token_key" ON "reservation"("cancel_token");

-- AddForeignKey
ALTER TABLE "session" ADD CONSTRAINT "session_id_user_fkey" FOREIGN KEY ("id_user") REFERENCES "users"("id_user") ON DELETE CASCADE ON UPDATE CASCADE;
