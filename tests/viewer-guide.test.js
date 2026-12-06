import test from 'node:test';
import assert from 'node:assert/strict';
import {viewerShows,dayShows,upcomingShows,minskDay} from '../assets/guide.js';
const at=iso=>Date.parse('2026-12-'+iso+':00+03:00');
test('viewer guide excludes intermissions without modifying the playback schedule',()=>{
  const programme=[{id:'one',startMs:at('06T20:00'),premiere:true},{id:'inter',startMs:at('06T20:46'),filler:true},{id:'two',startMs:at('06T21:00')},{id:'tomorrow',startMs:at('07T00:00')}];
  assert.deepEqual(viewerShows(programme).map(p=>p.id),['one','two','tomorrow']);
  assert.deepEqual(upcomingShows(programme,at('06T20:18'),1).map(p=>p.id),['two']);
  assert.deepEqual(dayShows(programme,minskDay(at('06T23:59'))).map(p=>p.id),['one','two']);
  assert.equal(dayShows(programme,minskDay(at('07T00:00')))[0].id,'tomorrow');
  assert.equal(programme[1].id,'inter');
});
