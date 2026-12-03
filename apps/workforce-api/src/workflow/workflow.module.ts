import { Module } from '@nestjs/common';
import { LeaveService } from './leave.service';
import { SwapForfeitService } from './swap-forfeit.service';
import { OvertimeService } from './overtime.service';
import { TimesheetService } from './timesheet.service';
import { LeaveController, OvertimeController, TimesheetController } from './workflow.controller';

@Module({
  controllers: [LeaveController, OvertimeController, TimesheetController],
  providers: [LeaveService, SwapForfeitService, OvertimeService, TimesheetService],
  exports: [LeaveService, OvertimeService, TimesheetService],
})
export class WorkflowModule {}
