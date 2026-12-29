-- KI-Einschätzung des Verbrauchs: je Nutzer die jüngste, wird nach neuen Ablesungen neu erstellt
-- CreateTable
CREATE TABLE "InsightReport" (
    "userId" TEXT NOT NULL PRIMARY KEY,
    "status" TEXT NOT NULL,
    "dueAt" DATETIME NOT NULL,
    "generatedAt" DATETIME,
    "content" TEXT,
    "model" TEXT,
    "error" TEXT,
    CONSTRAINT "InsightReport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
