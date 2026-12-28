import { Global, Module } from '@nestjs/common';
import { CLOCK, SystemClock } from './clock';

// Expose the clock globally so services share one injectable time source
// that tests can replace with TestClock via overrideProvider(CLOCK).
@Global()
@Module({
  providers: [{ provide: CLOCK, useClass: SystemClock }],
  exports:   [CLOCK],
})
export class ClockModule {}
