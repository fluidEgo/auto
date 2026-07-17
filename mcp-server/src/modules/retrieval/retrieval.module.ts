import { Module } from '@nitrostack/core';
import { RetrievalTools } from './retrieval.tools.js';

@Module({
  name: 'retrieval',
  description: 'Codebase search, file reading, PDF/URL retrieval',
  controllers: [RetrievalTools]
})
export class RetrievalModule {}